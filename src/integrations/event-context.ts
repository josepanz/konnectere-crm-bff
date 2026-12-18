import type { Prisma } from '../generated/prisma/client.js';

type Stage = { name: string };

/** Contexto de un deal (sin PII: nada de emails ni teléfonos). El monto va como número para poder usar `gt/lt`. */
export function dealContext(deal: {
  title: string;
  amount: Prisma.Decimal | number | string;
  currency: string;
  ownerId: string;
  stage: Stage;
}): Record<string, unknown> {
  return {
    deal: {
      name: deal.title,
      stage: deal.stage.name,
      amount: Number(deal.amount),
      currency: deal.currency,
    },
    owner: { id: deal.ownerId },
  };
}

export function activityContext(activity: {
  subject: string;
  type: string;
  dueAt: Date | null;
  ownerId: string;
}): Record<string, unknown> {
  return {
    activity: {
      subject: activity.subject,
      type: activity.type,
      ...(activity.dueAt ? { dueAt: activity.dueAt.toISOString() } : {}),
    },
    owner: { id: activity.ownerId },
  };
}

export function contactContext(contact: {
  name: string;
  jobTitle: string | null;
  ownerId: string;
}): Record<string, unknown> {
  return {
    contact: { name: contact.name, ...(contact.jobTitle ? { jobTitle: contact.jobTitle } : {}) },
    owner: { id: contact.ownerId },
  };
}
