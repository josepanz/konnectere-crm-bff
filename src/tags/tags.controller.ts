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
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@konnectere/bff-kit';
import { z } from 'zod';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { parseOrBadRequest } from '../common/zod.js';
import { Prisma } from '../generated/prisma/client.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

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
@ApiCookieAuth('knx_sid')
@Controller('tags')
export class TagsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  @Get()
  @RequirePermissions('crm:contacts.read', 'crm:companies.read', 'crm:deals.read')
  list() {
    return this.prisma.tag.findMany({ orderBy: { name: 'asc' }, take: 500 });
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
