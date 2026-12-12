import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';

export const dashboardQuery = z.object({ pipelineId: z.uuid().optional() });

export interface MoneyByCurrency {
  currency: string;
  amount: string;
}

/** Suma `Decimal` de Prisma en una tabla `moneda -> total` sin perder precisión (centavos como bigint). */
class Money {
  private readonly cents = new Map<string, bigint>();

  add(currency: string, amount: { toString(): string }, factorPercent = 100): void {
    const [whole = '0', frac = ''] = amount.toString().split('.');
    const value = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0').slice(0, 2));
    this.cents.set(
      currency,
      (this.cents.get(currency) ?? 0n) + (value * BigInt(factorPercent)) / 100n,
    );
  }

  list(): MoneyByCurrency[] {
    return [...this.cents.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, cents]) => ({
        currency,
        amount: `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`,
      }));
  }
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /** KPIs: pipeline por etapa, monto ponderado, ganados del mes (UTC) y actividades vencidas. */
  async get(pipelineId: string | undefined, now: Date = new Date()) {
    const pipeline = await this.prisma.pipeline.findFirst({
      where: { deletedAt: null, ...(pipelineId ? { id: pipelineId } : {}) },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const overdueActivities = await this.prisma.activity.count({
      where: { deletedAt: null, completedAt: null, dueAt: { lt: now }, system: false },
    });
    if (!pipeline) {
      return {
        pipeline: null,
        stages: [],
        openDeals: 0,
        weighted: [],
        wonThisMonth: { count: 0, amounts: [] },
        overdueActivities,
      };
    }
    const groups = await this.prisma.deal.groupBy({
      by: ['stageId', 'currency', 'probability'],
      where: { deletedAt: null, pipelineId: pipeline.id },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const weighted = new Money();
    let openDeals = 0;
    const stages = pipeline.stages.map((stage) => {
      const money = new Money();
      let count = 0;
      for (const group of groups.filter((g) => g.stageId === stage.id)) {
        count += group._count._all;
        const sum = group._sum.amount ?? '0';
        money.add(group.currency, sum);
        if (stage.kind === 'OPEN') weighted.add(group.currency, sum, group.probability);
      }
      if (stage.kind === 'OPEN') openDeals += count;
      return {
        id: stage.id,
        name: stage.name,
        position: stage.position,
        kind: stage.kind,
        count,
        amounts: money.list(),
      };
    });
    const won = await this.prisma.deal.groupBy({
      by: ['currency'],
      where: {
        deletedAt: null,
        pipelineId: pipeline.id,
        stage: { kind: 'WON' },
        closedAt: { gte: monthStart },
      },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const wonMoney = new Money();
    let wonCount = 0;
    for (const row of won) {
      wonCount += row._count._all;
      wonMoney.add(row.currency, row._sum.amount ?? '0');
    }
    return {
      pipeline: { id: pipeline.id, name: pipeline.name },
      stages,
      openDeals,
      weighted: weighted.list(),
      wonThisMonth: { count: wonCount, amounts: wonMoney.list() },
      overdueActivities,
    };
  }
}
