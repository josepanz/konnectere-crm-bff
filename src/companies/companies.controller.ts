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
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RequirePermissions } from '@konnectere/bff-kit';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { expectedVersion } from '../common/optimistic.js';
import { parseOrBadRequest } from '../common/zod.js';
import { companyQuery, createCompanySchema, updateCompanySchema } from './company.dto.js';
import { CompaniesService } from './companies.service.js';

type Headers_ = Record<string, string | string[] | undefined>;

@ApiTags('companies')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @RequirePermissions('crm:companies.read')
  @ApiOperation({ summary: 'Listar empresas (cursor, búsqueda q, filtros y sort)' })
  list(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.companies.list(parseOrBadRequest(companyQuery, query), ctx);
  }

  @Get(':id')
  @RequirePermissions('crm:companies.read')
  get(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.companies.get(id, ctx);
  }

  @Post()
  @RequirePermissions('crm:companies.write')
  create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    return this.companies.create(ctx, parseOrBadRequest(createCompanySchema, body));
  }

  @Patch(':id')
  @RequirePermissions('crm:companies.write')
  @ApiOperation({ summary: 'Actualizar (If-Match o `version` obligatorio; 409 si cambió)' })
  update(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(updateCompanySchema, body);
    return this.companies.update(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('crm:companies.write')
  async remove(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
  ): Promise<void> {
    await this.companies.remove(ctx, id, expectedVersion(headers, undefined));
  }
}
