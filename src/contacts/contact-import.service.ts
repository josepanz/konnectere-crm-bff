import { Inject, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { parse } from 'csv-parse';
import { once } from 'node:events';
import { Transform, pipeline, type Readable, type Writable } from 'node:stream';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { Ctx } from '../common/ctx.js';
import { csvLine } from '../common/csv.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ownerScope, type OwnerScope } from '../common/ownership.js';
import { contactWhere } from './contacts.service.js';
import { importRowSchema, type ContactQuery } from './contact.dto.js';

export interface ImportError {
  /** Número de fila del archivo (la fila 1 es el encabezado). */
  row: number;
  field?: string;
  message: string;
}

export interface ImportReport {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  errors: ImportError[];
  /** `true` si hubo más errores que `IMPORT_MAX_REPORTED_ERRORS` (el conteo `failed` es el real). */
  errorsTruncated: boolean;
}

const HEADER_ALIASES: Record<string, string> = {
  name: 'name',
  nombre: 'name',
  email: 'email',
  correo: 'email',
  phone: 'phone',
  telefono: 'phone',
  teléfono: 'phone',
  jobtitle: 'jobTitle',
  cargo: 'jobTitle',
  company: 'company',
  empresa: 'company',
  tags: 'tags',
  etiquetas: 'tags',
};

const norm = (value: string): string => HEADER_ALIASES[value.trim().toLowerCase()] ?? value.trim();

/** Corta el stream si supera el tope de bytes (el import no debe cargar archivos enormes). */
function byteLimit(max: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length;
      if (seen > max) callback(new PayloadTooLargeException(`El archivo supera ${max} bytes`));
      else callback(null, chunk);
    },
  });
}

type ImportRow = ReturnType<typeof importRowSchema.parse>;

interface ExistingContact {
  name: string;
  phone: string | null;
  jobTitle: string | null;
  companyId: string | null;
  deletedAt: Date | null;
  tags: { id: string }[];
}

/** Las etiquetas del archivo vacías no cambian nada; si vienen, deben coincidir como conjunto. */
function sameTags(existing: { id: string }[], tagIds: string[]): boolean {
  return (
    tagIds.length === 0 ||
    (tagIds.length === existing.length && tagIds.every((id) => existing.some((t) => t.id === id)))
  );
}

/** Un campo ausente en el archivo no pisa el valor existente: sólo cuenta si viene informado. */
function matchesOptional<T>(incoming: T | undefined, current: T): boolean {
  return incoming === undefined || incoming === current;
}

function isUnchanged(
  existing: ExistingContact,
  row: ImportRow,
  companyId: string | null,
  tagIds: string[],
): boolean {
  return (
    existing.deletedAt === null &&
    existing.name === row.name &&
    matchesOptional(row.phone, existing.phone) &&
    matchesOptional(row.jobTitle, existing.jobTitle) &&
    (!row.company || existing.companyId === companyId) &&
    sameTags(existing.tags, tagIds)
  );
}

@Injectable()
export class ContactImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Importa contactos desde un CSV en streaming. Idempotente por `email`: crea, actualiza sólo si algo cambió
   * (`unchanged` en caso contrario) y restaura contactos borrados. Cada fila se valida por separado.
   */
  async importCsv(ctx: Ctx, input: Readable): Promise<ImportReport> {
    const { maxBytes, maxRows, maxReportedErrors } = this.config.import;
    const report: ImportReport = {
      total: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      failed: 0,
      errors: [],
      errorsTruncated: false,
    };
    const fail = (row: number, message: string, field?: string): void => {
      report.failed += 1;
      if (report.errors.length < maxReportedErrors) {
        report.errors.push({ row, message, ...(field ? { field } : {}) });
      } else report.errorsTruncated = true;
    };

    let line = 1;
    let lastSkipped = 0;
    const parser = parse({
      columns: (header: string[]) => header.map(norm),
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      skip_records_with_error: true,
      on_skip: (error: unknown) => {
        // csv-parse avisa una vez por cada error de la misma línea: se cuenta una sola vez.
        const at = (error as { lines?: number }).lines ?? line + 1;
        if (at === lastSkipped) return;
        lastSkipped = at;
        report.total += 1;
        fail(at, 'CSV mal formado (comillas o delimitadores inválidos)');
      },
      info: true,
    });
    // `pipeline` propaga errores (tope de bytes, cuerpo cortado) al parser, que hace fallar la iteración.
    pipeline(input, byteLimit(maxBytes), parser, () => undefined);

    const companies = new Map<string, string>();
    const tags = new Map<string, string>();
    const scope = ownerScope(ctx, 'contacts');

    for await (const item of parser as AsyncIterable<{
      record: Record<string, string>;
      info: { lines: number };
    }>) {
      line = item.info.lines;
      report.total += 1;
      if (report.total > maxRows) {
        throw new PayloadTooLargeException(`Máximo ${maxRows} filas por importación`);
      }
      const parsed = importRowSchema.safeParse(item.record);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        fail(line, issue?.message ?? 'fila inválida', issue?.path[0]?.toString());
        continue;
      }
      try {
        const outcome = await this.upsertRow(ctx, parsed.data, { companies, tags, scope });
        report[outcome] += 1;
      } catch (error) {
        fail(line, error instanceof Error ? 'No se pudo guardar la fila' : 'error desconocido');
      }
    }

    report.errors.sort((a, b) => a.row - b.row);
    await this.integrations.audit(
      ctx,
      'crm.contact.import',
      { type: 'import', id: ctx.requestId },
      {
        total: report.total,
        created: report.created,
        updated: report.updated,
        unchanged: report.unchanged,
        failed: report.failed,
      },
    );
    return report;
  }

  private async upsertRow(
    ctx: Ctx,
    row: ImportRow,
    caches: { companies: Map<string, string>; tags: Map<string, string>; scope: OwnerScope },
  ): Promise<'created' | 'updated' | 'unchanged'> {
    const { companies, tags, scope } = caches;
    const companyId = row.company ? await this.companyId(ctx, row.company, companies) : null;
    const tagIds = await this.tagIds(ctx, row.tags, tags);
    const existing = await this.prisma.contact.findUnique({
      where: { email: row.email },
      include: { tags: { select: { id: true } } },
    });
    if (!existing) {
      await this.prisma.contact.create({
        data: {
          name: row.name,
          email: row.email,
          phone: row.phone ?? null,
          jobTitle: row.jobTitle ?? null,
          companyId,
          ownerId: ctx.userId,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
          tags: { connect: tagIds.map((id) => ({ id })) },
        },
      });
      return 'created';
    }
    const active = existing.deletedAt === null;
    // BOLA: un contacto vivo de otro usuario no se pisa sin crm:contacts.write.all (error genérico de fila).
    if (active && scope.write && existing.ownerId !== scope.write) {
      throw new Error('contacto de otro usuario');
    }
    const unchanged = isUnchanged(existing, row, companyId, tagIds);
    if (unchanged) return 'unchanged';
    await this.prisma.contact.update({
      where: { id: existing.id },
      data: {
        name: row.name,
        deletedAt: null,
        // Restaurar uno borrado lo deja a nombre de quien importa.
        ...(active ? {} : { ownerId: ctx.userId }),
        ...(row.phone !== undefined ? { phone: row.phone } : {}),
        ...(row.jobTitle !== undefined ? { jobTitle: row.jobTitle } : {}),
        ...(row.company ? { companyId } : {}),
        ...(tagIds.length > 0 ? { tags: { set: tagIds.map((id) => ({ id })) } } : {}),
        updatedBy: ctx.userId,
        version: { increment: 1 },
      },
    });
    return 'updated';
  }

  private async companyId(ctx: Ctx, name: string, cache: Map<string, string>): Promise<string> {
    const key = name.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;
    const found = await this.prisma.company.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null },
      select: { id: true },
    });
    const id =
      found?.id ??
      (
        await this.prisma.company.create({
          data: { name, ownerId: ctx.userId, createdBy: ctx.userId, updatedBy: ctx.userId },
          select: { id: true },
        })
      ).id;
    cache.set(key, id);
    return id;
  }

  private async tagIds(
    ctx: Ctx,
    raw: string | undefined,
    cache: Map<string, string>,
  ): Promise<string[]> {
    const names = [
      ...new Set(
        (raw ?? '')
          .split(/[;|]/)
          .map((n) => n.trim().slice(0, 60))
          .filter(Boolean),
      ),
    ];
    const ids: string[] = [];
    for (const name of names) {
      const cached = cache.get(name.toLowerCase());
      if (cached) {
        ids.push(cached);
        continue;
      }
      const existing = await this.prisma.tag.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      const id =
        existing?.id ??
        (
          await this.prisma.tag.create({
            data: { name, createdBy: ctx.userId },
            select: { id: true },
          })
        ).id;
      cache.set(name.toLowerCase(), id);
      ids.push(id);
    }
    return ids;
  }

  /** Exporta los contactos (mismos filtros que el listado) como CSV, en tandas, respetando el backpressure. */
  async exportCsv(query: ContactQuery, out: Writable, ctx: Ctx): Promise<void> {
    const scope = ownerScope(ctx, 'contacts');
    const write = async (text: string): Promise<boolean> => {
      if (out.destroyed) return false;
      if (!out.write(text)) await once(out, 'drain');
      return true;
    };
    await write(
      csvLine(['name', 'email', 'phone', 'jobTitle', 'company', 'tags', 'owner', 'createdAt']),
    );
    const where = contactWhere(query, scope);
    let cursor: string | undefined;
    for (;;) {
      const rows = await this.prisma.contact.findMany({
        where,
        orderBy: { id: 'asc' },
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { tags: { select: { name: true } }, company: { select: { name: true } } },
      });
      for (const row of rows) {
        const alive = await write(
          csvLine([
            row.name,
            row.email,
            row.phone,
            row.jobTitle,
            row.company?.name,
            row.tags.map((t) => t.name).join(';'),
            row.ownerId,
            row.createdAt,
          ]),
        );
        if (!alive) return;
      }
      if (rows.length < 500) return;
      cursor = rows.at(-1)?.id;
    }
  }
}
