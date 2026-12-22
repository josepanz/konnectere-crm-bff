import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RequirePermissions } from '@konnectere/bff-kit';
import { z } from 'zod';
import { paginate, parseSort } from '../common/pagination.js';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { parseOrBadRequest } from '../common/zod.js';
import { Prisma, type Tag } from '../generated/prisma/client.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Tope del modo compatible (sin `limit`/`cursor`): el picker de etiquetas lee todo en una llamada. */
const LEGACY_LIMIT = 500;

const tagListQuery = z.object({
  cursor: z.string().max(600).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().trim().max(100).optional(),
});

const createTagSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'color hexadecimal #rrggbb')
      .nullable()
      .optional(),
  })
  .strict();

@ApiTags('tags')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('tags')
export class TagsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  @Get()
  @RequirePermissions('crm:contacts.read', 'crm:companies.read', 'crm:deals.read')
  @ApiOperation({
    summary:
      'Listar etiquetas. Con `limit`/`cursor`: `{ items, nextCursor }`. Sin ellos: arreglo (hasta 500) y header `X-Next-Cursor` si hay más',
  })
  async list(@Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parseOrBadRequest(tagListQuery, query);
    const paged = input.limit !== undefined || input.cursor !== undefined;
    const filters: Prisma.TagWhereInput = input.q
      ? { name: { contains: input.q, mode: 'insensitive' } }
      : {};
    const page = await paginate<Tag, Prisma.TagWhereInput>({
      limit: input.limit ?? LEGACY_LIMIT,
      cursor: input.cursor,
      sort: parseSort('name', { name: 'string' }, { field: 'name', dir: 'asc' }),
      find: ({ after, orderBy, take }) =>
        this.prisma.tag.findMany({
          where: after ? { AND: [filters, after] } : filters,
          orderBy,
          take,
        }),
    });
    if (paged) return page;
    // Compatibilidad: arreglo plano; el aviso de que hay más va en un header.
    if (page.nextCursor) res.setHeader('X-Next-Cursor', page.nextCursor);
    return page.items;
  }

  @Post()
  @RequirePermissions('crm:contacts.write', 'crm:companies.write', 'crm:deals.write')
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const input = parseOrBadRequest(createTagSchema, body);
    try {
      const tag = await this.prisma.tag.create({ data: { ...input, createdBy: ctx.userId } });
      await this.integrations.audit(ctx, 'crm.tag.create', { type: 'tag', id: tag.id });
      return tag;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ya existe una etiqueta con ese nombre');
      }
      throw error;
    }
  }

  /** Las etiquetas son rótulos: se eliminan de verdad (y se desasocian) en lugar de borrado lógico. */
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('crm:contacts.write', 'crm:companies.write', 'crm:deals.write')
  async remove(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    try {
      await this.prisma.tag.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Etiqueta no encontrada');
      }
      throw error;
    }
    await this.integrations.audit(ctx, 'crm.tag.delete', { type: 'tag', id });
  }
}
