import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RateLimit, RequirePermissions } from '@konnectere/bff-kit';
import type { Request, Response } from 'express';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { expectedVersion } from '../common/optimistic.js';
import { parseOrBadRequest } from '../common/zod.js';
import { ContactImportService, type ImportReport } from './contact-import.service.js';
import { contactQuery, createContactSchema, updateContactSchema } from './contact.dto.js';
import { ContactsService } from './contacts.service.js';

type Headers_ = Record<string, string | string[] | undefined>;

@ApiTags('contacts')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('contacts')
export class ContactsController {
  constructor(
    private readonly contacts: ContactsService,
    private readonly imports: ContactImportService,
  ) {}

  @Get()
  @RequirePermissions('crm:contacts.read')
  @ApiOperation({ summary: 'Listar contactos (cursor, búsqueda q, filtros y sort)' })
  list(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.contacts.list(parseOrBadRequest(contactQuery, query), ctx);
  }

  @Get('export')
  @RequirePermissions('crm:contacts.read')
  // Recorre toda la tabla en tandas: cupo por usuario.
  @RateLimit({ max: 5, windowMs: 60_000, key: 'session' })
  @ApiOperation({ summary: 'Exportar contactos a CSV (streaming; acepta los filtros del listado)' })
  async export(
    @CurrentCtx() ctx: Ctx,
    @Query() query: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const filters = parseOrBadRequest(contactQuery, query);
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="contacts.csv"');
    try {
      await this.imports.exportCsv(filters, res, ctx);
    } finally {
      res.end();
    }
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('crm:import.write')
  // Hasta miles de upserts por archivo: cupo por usuario.
  @RateLimit({ max: 5, windowMs: 60_000, key: 'session' })
  @ApiOperation({
    summary: 'Importar contactos desde CSV (cuerpo `text/csv` en streaming; idempotente por email)',
  })
  import(@CurrentCtx() ctx: Ctx, @Req() req: Request): Promise<ImportReport> {
    if (!req.is('text/csv'))
      throw new UnsupportedMediaTypeException('Content-Type debe ser text/csv');
    return this.imports.importCsv(ctx, req);
  }

  @Get(':id')
  @RequirePermissions('crm:contacts.read')
  get(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.contacts.get(id, ctx);
  }

  @Post()
  @RequirePermissions('crm:contacts.write')
  create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    return this.contacts.create(ctx, parseOrBadRequest(createContactSchema, body));
  }

  @Patch(':id')
  @RequirePermissions('crm:contacts.write')
  @ApiOperation({ summary: 'Actualizar (If-Match o `version` obligatorio; 409 si cambió)' })
  update(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(updateContactSchema, body);
    return this.contacts.update(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('crm:contacts.write')
  async remove(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
  ): Promise<void> {
    await this.contacts.remove(ctx, id, expectedVersion(headers, undefined));
  }
}
