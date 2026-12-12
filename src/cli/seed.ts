import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { DEFAULT_STAGES } from '../pipelines/pipeline.dto.js';

/**
 * Seed de DESARROLLO con datos ficticios (empresas genéricas). Idempotente: si ya hay empresas no hace nada
 * (usar `--force` para agregar igualmente). Se niega a correr con NODE_ENV=production.
 * `SEED_OWNER_ID` = userId de la sesión que será owner de los datos (por defecto, un id de ejemplo).
 */
const COMPANIES: [string, string, 'SMALL' | 'MEDIUM' | 'LARGE' | 'ENTERPRISE', string, string][] = [
  ['Acme Corporation', 'Manufactura', 'ENTERPRISE', 'US', 'Springfield'],
  ['Globex Industries', 'Tecnología', 'LARGE', 'US', 'Cypress Creek'],
  ['Initech Software', 'Software', 'MEDIUM', 'US', 'Austin'],
  ['Umbrella Logistics', 'Logística', 'LARGE', 'GB', 'Londres'],
  ['Hooli Cloud', 'Servicios en la nube', 'ENTERPRISE', 'US', 'Palo Alto'],
  ['Stark Retail', 'Retail', 'MEDIUM', 'MX', 'Ciudad de México'],
  ['Wayne Foods', 'Alimentos', 'LARGE', 'AR', 'Buenos Aires'],
  ['Soylent Agro', 'Agroindustria', 'SMALL', 'PY', 'Asunción'],
];

const FIRST = [
  'Ana',
  'Bruno',
  'Carla',
  'Diego',
  'Elena',
  'Fabián',
  'Gabriela',
  'Hugo',
  'Inés',
  'Javier',
  'Karina',
  'Luis',
];
const LAST = [
  'Gómez',
  'Pérez',
  'Rossi',
  'Silva',
  'Duarte',
  'Benítez',
  'Martínez',
  'Ortiz',
  'Fernández',
  'Núñez',
];
const TITLES = [
  'Director Comercial',
  'Gerente de Compras',
  'CTO',
  'Jefa de Operaciones',
  'Analista',
  'CEO',
];

function pick<T>(list: readonly T[], index: number): T {
  const item = list[index % list.length];
  if (item === undefined) throw new Error('lista vacía');
  return item;
}

interface SeedContext {
  prisma: PrismaClient;
  owner: string;
  audit: { ownerId: string; createdBy: string; updatedBy: string };
}

type SeedPipeline = Awaited<ReturnType<typeof ensurePipeline>>;
type SeedCompany = Awaited<ReturnType<typeof seedCompanies>>[number];
type SeedContact = Awaited<ReturnType<typeof seedContacts>>[number];

async function ensurePipeline({ prisma, owner }: SeedContext) {
  const include = { stages: { orderBy: { position: 'asc' } } } as const;
  const existing = await prisma.pipeline.findFirst({ where: { deletedAt: null }, include });
  if (existing) return existing;
  return prisma.pipeline.create({
    data: {
      name: 'Ventas',
      isDefault: true,
      createdBy: owner,
      updatedBy: owner,
      stages: {
        create: DEFAULT_STAGES.map((stage, position) => ({
          ...stage,
          position,
          createdBy: owner,
          updatedBy: owner,
        })),
      },
    },
    include,
  });
}

function seedTags({ prisma, owner }: SeedContext) {
  return Promise.all(
    [
      ['cliente', '#2563eb'],
      ['prospecto', '#16a34a'],
      ['estratégico', '#9333ea'],
    ].map(([name, color]) =>
      prisma.tag.upsert({
        where: { name: name as string },
        update: {},
        create: { name: name as string, color: color as string, createdBy: owner },
      }),
    ),
  );
}

async function seedCompanies(ctx: SeedContext, tags: { id: string }[]) {
  const companies = [];
  for (const [name, industry, size, country, city] of COMPANIES) {
    companies.push(
      await ctx.prisma.company.create({
        data: {
          name,
          industry,
          size,
          country,
          city,
          website: `https://www.${name.toLowerCase().split(' ')[0]}.example.test`,
          taxId: `${country}-${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`,
          ...ctx.audit,
          tags: { connect: [{ id: pick(tags, Math.floor(Math.random() * tags.length)).id }] },
        },
      }),
    );
  }
  return companies;
}

async function seedContacts(ctx: SeedContext, companies: { id: string }[]) {
  const contacts = [];
  for (let i = 0; i < 24; i += 1) {
    const first = pick(FIRST, i % FIRST.length);
    const last = pick(LAST, (i * 3) % LAST.length);
    const company = pick(companies, i % companies.length);
    const slug = `${first}.${last}.${i}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    contacts.push(
      await ctx.prisma.contact.upsert({
        where: { email: `${slug}@example.test` },
        update: {},
        create: {
          name: `${first} ${last}`,
          email: `${slug}@example.test`,
          phone: `+595 981 ${String(100000 + i * 137).slice(0, 6)}`,
          jobTitle: pick(TITLES, i % TITLES.length),
          companyId: company.id,
          ...ctx.audit,
        },
      }),
    );
  }
  return contacts;
}

async function seedDeals(
  ctx: SeedContext,
  data: { pipeline: SeedPipeline; companies: SeedCompany[]; contacts: SeedContact[] },
): Promise<void> {
  const { prisma, audit } = ctx;
  const { pipeline, companies, contacts } = data;
  const stages = pipeline.stages;
  const now = Date.now();
  const day = 86_400_000;
  for (let i = 0; i < 30; i += 1) {
    const stage = pick(stages, i % stages.length);
    const contact = pick(contacts, i % contacts.length);
    const deal = await prisma.deal.create({
      data: {
        title: `${pick(['Licencias', 'Renovación', 'Implementación', 'Soporte anual', 'Consultoría'], i % 5)} ${pick(companies, i % companies.length).name}`,
        amount: String(1000 + ((i * 7919) % 90) * 500),
        currency: i % 6 === 0 ? 'EUR' : 'USD',
        pipelineId: pipeline.id,
        stageId: stage.id,
        probability: stage.defaultProbability,
        expectedCloseDate: new Date(now + ((i % 12) - 3) * 7 * day),
        closedAt: stage.kind === 'OPEN' ? null : new Date(now - (i % 10) * day),
        companyId: contact.companyId,
        contactId: contact.id,
        ...audit,
      },
    });
    if (i % 3 === 0) {
      await prisma.activity.create({
        data: {
          type: pick(['CALL', 'MEETING', 'TASK'] as const, i % 3),
          subject: pick(
            ['Llamada de seguimiento', 'Reunión de descubrimiento', 'Enviar propuesta'],
            ((i / 3) % 3) | 0,
          ),
          dueAt: new Date(now + ((i % 9) - 4) * day),
          dealId: deal.id,
          contactId: contact.id,
          companyId: contact.companyId,
          ...audit,
        },
      });
    }
  }
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('El seed de datos demo no corre con NODE_ENV=production');
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL requerido');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const owner = process.env.SEED_OWNER_ID ?? 'seed-owner';
  const ctx: SeedContext = {
    prisma,
    owner,
    audit: { ownerId: owner, createdBy: owner, updatedBy: owner },
  };
  try {
    if ((await prisma.company.count()) > 0 && !process.argv.includes('--force')) {
      process.stdout.write(
        'Ya hay datos: nada que hacer (usar --force para agregar igualmente).\n',
      );
      return;
    }
    const pipeline = await ensurePipeline(ctx);
    const tags = await seedTags(ctx);
    const companies = await seedCompanies(ctx, tags);
    const contacts = await seedContacts(ctx, companies);
    await seedDeals(ctx, { pipeline, companies, contacts });
    process.stdout.write(
      `Seed listo: ${companies.length} empresas, ${contacts.length} contactos, 30 deals (owner ${owner}).\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
