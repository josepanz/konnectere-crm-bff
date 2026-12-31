import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  OWN_PERMISSIONS,
  boot,
  TEST_ORIGIN,
  type Harness,
  type TestUser,
} from '../support/harness.js';

let h: Harness;
let admin: TestUser;
let viewer: TestUser;

const NIL = '00000000-0000-7000-8000-000000000000';

beforeAll(async () => {
  h = await boot();
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  admin = h.user('admin', ALL_PERMISSIONS);
  viewer = h.user('viewer', [
    'crm:contacts.read',
    'crm:deals.read',
    'crm:companies.read',
    'crm:contacts.read.all',
    'crm:deals.read.all',
    'crm:companies.read.all',
  ]);
});

interface Stage {
  id: string;
  name: string;
  kind: string;
  position: number;
  version: number;
}

async function pipeline() {
  const res = await h.as(admin).post('/pipelines').send({ name: 'Ventas' }).expect(201);
  return res.body as { id: string; stages: Stage[] };
}

describe('autenticación, CSRF y permisos', () => {
  it('sin sesión: 401 problem+json; health es público', async () => {
    const res = await h.anonymous().get('/api/crm/v1/companies').expect(401);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.headers['x-request-id']).toBeTruthy();
    const live = await h.anonymous().get('/api/crm/v1/health').expect(200);
    expect(live.headers['x-service-version']).toBe('test');
    await h.anonymous().get('/api/crm/v1/health/ready').expect(200);
  });

  it('mutación sin token CSRF: 403', async () => {
    const res = await h
      .anonymous()
      .post('/api/crm/v1/companies')
      .set('Cookie', admin.cookie)
      .set('Origin', TEST_ORIGIN)
      .send({ name: 'Acme' })
      .expect(403);
    expect(res.body.detail).toMatch(/CSRF/);
  });

  describe('origen en mutaciones con sesión', () => {
    const post = (u: TestUser) =>
      h
        .anonymous()
        .post('/api/crm/v1/companies')
        .set('Cookie', u.cookie)
        .set('X-CSRF-Token', u.csrf);

    it('Origin de APP_BASE_URL o same-origin pasan; ajeno, cross-site, same-site y sin cabeceras => 403', async () => {
      await post(admin).set('Origin', TEST_ORIGIN).send({ name: 'Por origen' }).expect(201);
      await post(admin)
        .set('Sec-Fetch-Site', 'same-origin')
        .send({ name: 'Por fetch-site' })
        .expect(201);
      const foreign = await post(admin)
        .set('Origin', 'https://evil.acme.test')
        .send({ name: 'X' })
        .expect(403);
      expect(foreign.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(foreign.body.detail).toMatch(/Origen/);
      await post(admin).set('Sec-Fetch-Site', 'cross-site').send({ name: 'X' }).expect(403);
      await post(admin).set('Sec-Fetch-Site', 'same-site').send({ name: 'X' }).expect(403);
      await post(admin).send({ name: 'X' }).expect(403);
    });

    it('COOKIE_PREFIX=acme: lee __Host-acme_sid y __Host-acme_csrf; los nombres knx_* no sirven', async () => {
      const acme = await boot({ COOKIE_PREFIX: 'acme', ALLOWED_ORIGINS: 'https://crm.acme.test' });
      try {
        expect(acme.cookieNames).toEqual({ session: '__Host-acme_sid', csrf: '__Host-acme_csrf' });
        const u = acme.user('acme', ALL_PERMISSIONS);
        const http = () => acme.anonymous();
        await http()
          .get('/api/crm/v1/companies')
          .set('Cookie', u.cookie.replace('__Host-acme_sid', '__Host-knx_sid'))
          .expect(401);
        // La sesión sin `__Host-` (la que podría plantar un subdominio) tampoco autentica.
        await http()
          .get('/api/crm/v1/companies')
          .set('Cookie', u.cookie.replace('__Host-acme_sid', 'acme_sid'))
          .expect(401);
        const create = (cookie: string, origin: string) =>
          http()
            .post('/api/crm/v1/companies')
            .set('Cookie', cookie)
            .set('X-CSRF-Token', u.csrf)
            .set('Origin', origin)
            .send({ name: 'Acme' });
        await create(u.cookie, 'https://crm.acme.test').expect(201);
        // ALLOWED_ORIGINS reemplaza al origen de APP_BASE_URL.
        await create(u.cookie, TEST_ORIGIN).expect(403);
        // La CSRF sin `__Host-` no se acepta cuando la configuración la exige.
        await create(
          u.cookie.replace('__Host-acme_csrf', 'acme_csrf'),
          'https://crm.acme.test',
        ).expect(403);
        const docs = await http().get('/api/crm/v1/docs-json').expect(200);
        expect(docs.body.components.securitySchemes.session).toMatchObject({
          in: 'cookie',
          name: '__Host-acme_sid',
        });
      } finally {
        await acme.close();
      }
    });
  });

  it('un viewer lee pero no escribe (403) ni importa ni configura pipelines', async () => {
    const v = h.as(viewer);
    await v.get('/companies').expect(200);
    await v.get('/deals').expect(200);
    await v.get('/pipelines').expect(200);
    await v.post('/companies').send({ name: 'X' }).expect(403);
    await v.post('/contacts').send({ name: 'X' }).expect(403);
    await v.post('/deals').send({ title: 'X', currency: 'USD' }).expect(403);
    await v.post('/pipelines').send({ name: 'P' }).expect(403);
    await v.get('/activities').expect(403);
    await v
      .post('/contacts/import')
      .set('Content-Type', 'text/csv')
      .send('name,email\nA,a@example.test')
      .expect(403);
  });

  it('platform:admin satisface cualquier permiso', async () => {
    const root = h.user('root', ['platform:admin']);
    await h.as(root).post('/companies').send({ name: 'Root Co' }).expect(201);
  });
});

describe('alcance por dueño (BOLA)', () => {
  let ana: TestUser;
  let beto: TestUser;
  beforeEach(() => {
    ana = h.user('ana', OWN_PERMISSIONS);
    beto = h.user('beto', OWN_PERMISSIONS);
  });

  it('empresas: cada uno lista solo lo suyo aunque pida ownerId ajeno; por id ajeno 404', async () => {
    const mine = await h.as(ana).post('/companies').send({ name: 'Ana Co' }).expect(201);
    const theirs = await h.as(beto).post('/companies').send({ name: 'Beto Co' }).expect(201);
    const list = await h.as(ana).get(`/companies?ownerId=${beto.userId}`).expect(200);
    expect(list.body.items.map((c: { name: string }) => c.name)).toEqual(['Ana Co']);
    await h.as(ana).get(`/companies/${mine.body.id}`).expect(200);
    await h.as(ana).get(`/companies/${theirs.body.id}`).expect(404);
    await h.as(ana).get(`/companies/${theirs.body.id}/timeline`).expect(404);
    await h
      .as(ana)
      .patch(`/companies/${theirs.body.id}`)
      .send({ name: 'Hack', version: 1 })
      .expect(404);
    await h.as(ana).delete(`/companies/${theirs.body.id}`).set('If-Match', '"1"').expect(404);
    // Con lectura global (admin) ve las dos.
    const all = await h.as(admin).get('/companies').expect(200);
    expect(all.body.items).toHaveLength(2);
    const byOwner = await h.as(admin).get(`/companies?ownerId=${beto.userId}`).expect(200);
    expect(byOwner.body.items.map((c: { name: string }) => c.name)).toEqual(['Beto Co']);
  });

  it('asignar a otro usuario exige write.all (403); admin puede', async () => {
    await h.as(ana).post('/companies').send({ name: 'X', ownerId: beto.userId }).expect(403);
    await h.as(ana).post('/contacts').send({ name: 'X', ownerId: beto.userId }).expect(403);
    const own = await h.as(ana).post('/companies').send({ name: 'Mía' }).expect(201);
    await h
      .as(ana)
      .patch(`/companies/${own.body.id}`)
      .send({ ownerId: beto.userId, version: 1 })
      .expect(403);
    await h.as(admin).post('/companies').send({ name: 'Y', ownerId: beto.userId }).expect(201);
  });

  it('contactos, deals y actividades: lectura, edición y export limitados al dueño', async () => {
    await pipeline();
    const contact = await h
      .as(beto)
      .post('/contacts')
      .send({ name: 'Cliente Beto', email: 'cb@example.test' })
      .expect(201);
    const deal = await h
      .as(beto)
      .post('/deals')
      .send({ title: 'Deal Beto', currency: 'USD', amount: '10' })
      .expect(201);
    const activity = await h
      .as(beto)
      .post('/activities')
      .send({ type: 'TASK', subject: 'Llamar' })
      .expect(201);
    await h.as(ana).get(`/contacts/${contact.body.id}`).expect(404);
    await h.as(ana).get(`/contacts/${contact.body.id}/timeline`).expect(404);
    await h.as(ana).get(`/deals/${deal.body.id}`).expect(404);
    await h.as(ana).get(`/activities/${activity.body.id}`).expect(404);
    expect((await h.as(ana).get('/contacts').expect(200)).body.items).toHaveLength(0);
    expect((await h.as(ana).get('/deals').expect(200)).body.items).toHaveLength(0);
    expect((await h.as(ana).get('/activities').expect(200)).body.items).toHaveLength(0);
    const board = await h.as(ana).get('/deals/board').expect(200);
    expect(board.body.columns.reduce((n: number, c: { count: number }) => n + c.count, 0)).toBe(0);
    const stageId = board.body.columns[1].stage.id as string;
    await h.as(ana).patch(`/deals/${deal.body.id}/stage`).send({ stageId, version: 1 }).expect(404);
    await h
      .as(ana)
      .patch(`/activities/${activity.body.id}`)
      .send({ completed: true, version: 1 })
      .expect(404);
    const csv = await h.as(ana).get('/contacts/export').expect(200);
    expect(csv.text).not.toContain('cb@example.test');
    const kpis = await h.as(ana).get('/dashboard').expect(200);
    expect(kpis.body.openDeals).toBe(0);
    // El import no pisa el contacto vivo de otro usuario.
    const report = await h
      .as(ana)
      .post('/contacts/import')
      .set('Content-Type', 'text/csv')
      .send('name,email\nPisado,cb@example.test')
      .expect(200);
    expect(report.body).toMatchObject({ failed: 1, updated: 0 });
    expect((await h.as(beto).get(`/contacts/${contact.body.id}`).expect(200)).body.name).toBe(
      'Cliente Beto',
    );
  });
});

describe('empresas', () => {
  it('crea con auditoría de sesión, valida y rechaza campos desconocidos', async () => {
    const a = h.as(admin);
    const res = await a
      .post('/companies')
      .send({ name: ' Acme Corporation ', country: 'us', website: 'https://acme.example.test' })
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Acme Corporation',
      country: 'US',
      version: 1,
      createdBy: 'user-admin',
      ownerId: 'user-admin',
    });
    await a.post('/companies').send({ name: '' }).expect(400);
    await a.post('/companies').send({ name: 'X', hack: 1 }).expect(400);
    await a.post('/companies').send({ name: 'X', website: 'javascript:alert(1)' }).expect(400);
  });

  it('actualiza con version; 409 si otro usuario modificó; 428 sin version; If-Match', async () => {
    const a = h.as(admin);
    const created = (await a.post('/companies').send({ name: 'Globex' }).expect(201)).body;
    const ok = await a
      .patch(`/companies/${created.id}`)
      .send({ name: 'Globex SA', version: 1 })
      .expect(200);
    expect(ok.body).toMatchObject({ name: 'Globex SA', version: 2, updatedBy: 'user-admin' });

    const stale = await a
      .patch(`/companies/${created.id}`)
      .send({ name: 'Otro', version: 1 })
      .expect(409);
    expect(stale.headers['content-type']).toMatch(/problem\+json/);
    expect(stale.body.status).toBe(409);

    await a.patch(`/companies/${created.id}`).send({ name: 'Sin version' }).expect(428);
    await a
      .patch(`/companies/${created.id}`)
      .set('If-Match', '"2"')
      .send({ name: 'Con header' })
      .expect(200);
    await a
      .patch(`/companies/${created.id}`)
      .set('If-Match', 'W/"2"')
      .send({ name: 'Viejo' })
      .expect(409);
    await a
      .patch(`/companies/${created.id}`)
      .set('If-Match', 'abc')
      .send({ name: 'x' })
      .expect(400);
    await a
      .patch(`/companies/${created.id}`)
      .set('If-Match', '3')
      .send({ name: 'x', version: 9 })
      .expect(400);
    await a.patch(`/companies/${NIL}`).send({ name: 'x', version: 1 }).expect(404);
  });

  it('actualizaciones concurrentes con la misma versión: una gana, las otras 409', async () => {
    const a = h.as(admin);
    const created = (await a.post('/companies').send({ name: 'Race' }).expect(201)).body;
    const results = await Promise.all(
      ['A', 'B', 'C'].map((n) =>
        a.patch(`/companies/${created.id}`).send({ name: `Race ${n}`, version: 1 }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await a.get(`/companies/${created.id}`)).body.version).toBe(2);
  });

  it('borrado lógico: DELETE exige If-Match (428 sin él, 409 si es viejo); desaparece del listado y da 404', async () => {
    const a = h.as(admin);
    const c = (await a.post('/companies').send({ name: 'Borrar' }).expect(201)).body;
    await a.delete(`/companies/${c.id}`).expect(428);
    await a.delete(`/companies/${c.id}`).set('If-Match', '5').expect(409);
    await a.delete(`/companies/${c.id}`).set('If-Match', '"1"').expect(204);
    await a.get(`/companies/${c.id}`).expect(404);
    await a.delete(`/companies/${c.id}`).set('If-Match', '"2"').expect(404);
    expect((await a.get('/companies').expect(200)).body.items).toHaveLength(0);
    const row = await h.prisma.company.findUnique({ where: { id: c.id } });
    expect(row?.deletedAt).not.toBeNull();
  });

  it('paginación por cursor estable, orden, filtros y búsqueda q', async () => {
    const a = h.as(admin);
    for (const name of ['Delta', 'Alfa', 'Charlie', 'Bravo', 'Echo']) {
      await a
        .post('/companies')
        .send({ name, industry: name === 'Echo' ? 'Retail' : 'Tech' })
        .expect(201);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: { body: { items: { name: string }[]; nextCursor: string | null } } = await a
        .get(`/companies?limit=2&sort=name${cursor ? `&cursor=${cursor}` : ''}`)
        .expect(200);
      seen.push(...res.body.items.map((i) => i.name));
      cursor = res.body.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen.map((s) => s.toLowerCase())).toEqual(['alfa', 'bravo', 'charlie', 'delta', 'echo']);

    expect((await a.get('/companies?sort=-name&limit=1').expect(200)).body.items[0].name).toBe(
      'Echo',
    );
    const q = await a.get('/companies?q=CHAR').expect(200);
    expect(q.body.items.map((i: { name: string }) => i.name)).toEqual(['Charlie']);
    expect((await a.get('/companies?industry=retail').expect(200)).body.items).toHaveLength(1);
    await a.get('/companies?sort=password').expect(400);
    await a.get('/companies?cursor=%%%').expect(400);
    await a.get('/companies?limit=1000').expect(400);
  });

  it('GET /tags sin limit devuelve hasta 500 y avisa con X-Next-Cursor si hay más', async () => {
    const a = h.as(admin);
    await h.prisma.tag.createMany({
      data: Array.from({ length: 501 }, (_, i) => ({
        name: `t${String(i).padStart(3, '0')}`,
        createdBy: 'x',
      })),
    });
    const res = await a.get('/tags').expect(200);
    expect(res.body).toHaveLength(500);
    expect(res.headers['x-next-cursor']).toEqual(expect.any(String));
    const rest = (await a.get(`/tags?cursor=${res.headers['x-next-cursor']}&limit=100`)).body;
    expect(rest.items.map((t: { name: string }) => t.name)).toEqual(['t500']);
  });

  it('etiquetas: asociar, duplicado 409 y desasociar al borrar la etiqueta', async () => {
    const a = h.as(admin);
    const tag = (await a.post('/tags').send({ name: 'vip', color: '#ff0000' }).expect(201)).body;
    await a.post('/tags').send({ name: 'vip' }).expect(409);
    await a.post('/tags').send({ name: 'x', color: 'rojo' }).expect(400);
    const c = (
      await a
        .post('/companies')
        .send({ name: 'Con tag', tagIds: [tag.id] })
        .expect(201)
    ).body;
    expect(c.tags).toEqual([{ id: tag.id, name: 'vip', color: '#ff0000' }]);
    await a
      .post('/companies')
      .send({ name: 'Mal tag', tagIds: [NIL] })
      .expect(422);
    expect((await a.get(`/companies?tagId=${tag.id}`)).body.items).toHaveLength(1);
    expect((await a.get('/tags')).body).toHaveLength(1);
    for (const name of ['b', 'c', 'd']) await a.post('/tags').send({ name }).expect(201);
    const p1 = (await a.get('/tags?limit=3').expect(200)).body;
    expect(p1.items.map((t: { name: string }) => t.name)).toEqual(['b', 'c', 'd']);
    expect(p1.nextCursor).toEqual(expect.any(String));
    const p2 = (await a.get(`/tags?limit=3&cursor=${p1.nextCursor}`).expect(200)).body;
    expect(p2.items.map((t: { name: string }) => t.name)).toEqual(['vip']);
    expect(p2.nextCursor).toBeNull();
    expect((await a.get('/tags?q=VI').expect(200)).body).toHaveLength(1);
    await h.prisma.tag.deleteMany({ where: { name: { in: ['b', 'c', 'd'] } } });
    await a.delete(`/tags/${tag.id}`).expect(204);
    await a.delete(`/tags/${tag.id}`).expect(404);
    expect((await a.get(`/companies/${c.id}`)).body.tags).toEqual([]);
  });
});

describe('contactos', () => {
  it('email único, normalizado; restaura un borrado; borrar empresa limpia referencias', async () => {
    const a = h.as(admin);
    const company = (await a.post('/companies').send({ name: 'Initech' }).expect(201)).body;
    const c = (
      await a
        .post('/contacts')
        .send({ name: 'Ana', email: 'ANA@Example.test', companyId: company.id })
        .expect(201)
    ).body;
    expect(c.email).toBe('ana@example.test');
    expect(c.company).toEqual({ id: company.id, name: 'Initech' });
    await a.post('/contacts').send({ name: 'Otra Ana', email: 'ana@example.test' }).expect(409);
    await a.post('/contacts').send({ name: 'Mala', email: 'no-es-email' }).expect(400);
    await a.post('/contacts').send({ name: 'Huérfana', companyId: NIL }).expect(422);

    const upd = await a
      .patch(`/contacts/${c.id}`)
      .send({ email: 'ana2@example.test', version: 1 })
      .expect(200);
    expect(upd.body.version).toBe(2);
    const other = (
      await a.post('/contacts').send({ name: 'Beto', email: 'beto@example.test' }).expect(201)
    ).body;
    await a
      .patch(`/contacts/${other.id}`)
      .send({ email: 'ana2@example.test', version: 1 })
      .expect(409);

    await a.delete(`/contacts/${c.id}`).set('If-Match', '2').expect(204);
    const again = await a
      .post('/contacts')
      .send({ name: 'Ana Renacida', email: 'ana2@example.test' })
      .expect(201);
    expect(again.body.id).toBe(c.id);
    expect(again.body.name).toBe('Ana Renacida');

    await a.delete(`/companies/${company.id}`).set('If-Match', '1').expect(204);
    await a.patch(`/contacts/${c.id}`).send({ companyId: company.id, version: 5 }).expect(422);
    expect((await a.get(`/contacts/${c.id}`)).body.company).toBeNull();
  });

  it('import CSV: filas inválidas reportadas, idempotente por email, crea empresas y etiquetas', async () => {
    const a = h.as(admin);
    const csv = [
      'name,email,phone,jobTitle,company,tags',
      'Ana Gómez,ana@example.test,+595 981 111111,CTO,Acme,cliente;vip',
      'Beto Pérez,BETO@example.test,,Gerente,Acme,cliente',
      ',sin-nombre@example.test,,,,',
      'Mala Fila,no-es-email,,,,',
      'Carla "Charly" Silva,carla@example.test,,,Globex,',
      'Fila sin email,,,,,',
    ].join('\n');
    const send = (body: string) =>
      a.post('/contacts/import').set('Content-Type', 'text/csv').send(body);

    const first = await send(csv).expect(200);
    expect(first.body).toMatchObject({ total: 6, created: 2, updated: 0, unchanged: 0, failed: 4 });
    expect(first.body.errors.map((e: { row: number }) => e.row)).toEqual([4, 5, 6, 7]);
    expect(first.body.errors[0]).toMatchObject({ field: 'name' });
    expect(first.body.errorsTruncated).toBe(false);

    const second = await send(csv).expect(200);
    expect(second.body).toMatchObject({ created: 0, updated: 0, unchanged: 2, failed: 4 });
    expect((await a.get('/contacts')).body.items).toHaveLength(2);
    expect(await h.prisma.company.count()).toBe(1);
    expect(await h.prisma.tag.count()).toBe(2);

    const third = await send('name,email\nAna G. Gómez,ana@example.test').expect(200);
    expect(third.body).toMatchObject({ created: 0, updated: 1 });
    const ana = await h.prisma.contact.findUnique({ where: { email: 'ana@example.test' } });
    expect(ana).toMatchObject({ name: 'Ana G. Gómez', version: 2, phone: '+595 981 111111' });
  });

  it('import: 415, encabezados en español, tope de bytes 413, tope de filas y errores truncados', async () => {
    const a = h.as(admin);
    await a
      .post('/contacts/import')
      .set('Content-Type', 'application/json')
      .send({ a: 1 })
      .expect(415);
    const es = await a
      .post('/contacts/import')
      .set('Content-Type', 'text/csv')
      .send('Nombre,Correo,Teléfono\nEva,eva@example.test,123')
      .expect(200);
    expect(es.body).toMatchObject({ created: 1, failed: 0 });

    const small = await boot({ IMPORT_MAX_BYTES: '50' });
    try {
      await small
        .as(small.user('imp', ['crm:import.write']))
        .post('/contacts/import')
        .set('Content-Type', 'text/csv')
        .send(`name,email\n${'x'.repeat(200)},a@example.test`)
        .expect(413);
    } finally {
      await small.close();
    }
    const rows = await boot({ IMPORT_MAX_ROWS: '2', IMPORT_MAX_REPORTED_ERRORS: '1' });
    try {
      const u = rows.as(rows.user('imp2', ['crm:import.write']));
      const bad = await u
        .post('/contacts/import')
        .set('Content-Type', 'text/csv')
        .send('name,email\n,a@example.test\n,b@example.test')
        .expect(200);
      expect(bad.body).toMatchObject({ failed: 2, errorsTruncated: true });
      expect(bad.body.errors).toHaveLength(1);
      await u
        .post('/contacts/import')
        .set('Content-Type', 'text/csv')
        .send('name,email\nA,a@example.test\nB,b@example.test\nC,c@example.test')
        .expect(413);
    } finally {
      await rows.close();
    }
  });

  it('export CSV en streaming con filtros y protección contra inyección de fórmulas', async () => {
    const a = h.as(admin);
    await a
      .post('/contacts')
      .send({ name: '=HYPERLINK("http://x")', email: 'evil@example.test' })
      .expect(201);
    await a
      .post('/contacts')
      .send({ name: 'Normal, con coma', email: 'ok@example.test' })
      .expect(201);
    const res = await a.get('/contacts/export').buffer(true).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe('name,email,phone,jobTitle,company,tags,owner,createdAt');
    expect(lines).toHaveLength(3);
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(res.text).toContain('"Normal, con coma"');
    const filtered = await a.get('/contacts/export?q=normal').buffer(true).expect(200);
    expect(filtered.text.trim().split('\r\n')).toHaveLength(2);
    await h.as(viewer).get('/contacts/export').expect(200);
  });

  it('timeline de contacto incluye las actividades de sus deals', async () => {
    const a = h.as(admin);
    await pipeline();
    const c = (await a.post('/contacts').send({ name: 'Cli' }).expect(201)).body;
    const d = (
      await a.post('/deals').send({ title: 'D', currency: 'USD', contactId: c.id }).expect(201)
    ).body;
    await a
      .post('/activities')
      .send({ type: 'CALL', subject: 'Llamar', contactId: c.id })
      .expect(201);
    await a
      .post('/activities')
      .send({ type: 'NOTE', subject: 'Del deal', dealId: d.id })
      .expect(201);
    const tl = await a.get(`/contacts/${c.id}/timeline`).expect(200);
    expect(tl.body.items.map((i: { subject: string }) => i.subject).sort()).toEqual([
      'Del deal',
      'Llamar',
    ]);
  });
});

describe('pipelines y etapas', () => {
  it('etapas por defecto, reordenar, editar, agregar, eliminar y proteger con 409', async () => {
    const a = h.as(admin);
    const p = await pipeline();
    expect(p.stages.map((s) => s.name)).toEqual([
      'Prospecto',
      'Calificado',
      'Propuesta',
      'Negociación',
      'Ganado',
      'Perdido',
    ]);
    expect((await a.get('/pipelines')).body[0].isDefault).toBe(true);

    const ids = p.stages.map((s) => s.id).reverse();
    const reordered = await a
      .put(`/pipelines/${p.id}/stages/order`)
      .send({ stageIds: ids })
      .expect(200);
    expect(reordered.body.stages.map((s: { id: string }) => s.id)).toEqual(ids);
    await a
      .put(`/pipelines/${p.id}/stages/order`)
      .send({ stageIds: ids.slice(1) })
      .expect(422);

    const stage = reordered.body.stages[0];
    const edit = await a
      .patch(`/pipelines/${p.id}/stages/${stage.id}`)
      .send({ name: 'Renombrada', defaultProbability: 5, version: stage.version })
      .expect(200);
    expect(edit.body.stages.find((s: { id: string }) => s.id === stage.id).name).toBe('Renombrada');
    await a
      .patch(`/pipelines/${p.id}/stages/${stage.id}`)
      .send({ name: 'Vieja', version: stage.version })
      .expect(409);

    const added = await a
      .post(`/pipelines/${p.id}/stages`)
      .send({ name: 'Extra', defaultProbability: 50 })
      .expect(201);
    expect(added.body.stages.at(-1).name).toBe('Extra');

    const deal = (
      await a
        .post('/deals')
        .send({ title: 'Ocupa etapa', currency: 'USD', stageId: stage.id })
        .expect(201)
    ).body;
    await a.delete(`/pipelines/${p.id}/stages/${stage.id}`).expect(409);
    await a.delete(`/pipelines/${p.id}`).expect(409);
    await a.delete(`/deals/${deal.id}`).set('If-Match', '1').expect(204);
    const removed = await a.delete(`/pipelines/${p.id}/stages/${stage.id}`).expect(200);
    expect(removed.body.stages.map((s: { position: number }) => s.position)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);

    const second = (
      await a
        .post('/pipelines')
        .send({
          name: 'Partners',
          isDefault: true,
          stages: [{ name: 'A', defaultProbability: 0, kind: 'OPEN' }],
        })
        .expect(201)
    ).body;
    const list = (await a.get('/pipelines')).body;
    expect(list.find((x: { id: string }) => x.id === second.id).isDefault).toBe(true);
    expect(list.find((x: { id: string }) => x.id === p.id).isDefault).toBe(false);
    const renamed = await a
      .patch(`/pipelines/${second.id}`)
      .send({ name: 'Partners 2', version: 1 })
      .expect(200);
    expect(renamed.body.version).toBe(2);
    await a.patch(`/pipelines/${second.id}`).send({ name: 'x', version: 1 }).expect(409);
    await a.delete(`/pipelines/${second.id}`).expect(204);
    await a.get(`/pipelines/${second.id}`).expect(404);
  });
});

describe('deals y kanban', () => {
  it('crea en la primera etapa con probabilidad por defecto; valida moneda y monto', async () => {
    const a = h.as(admin);
    await pipeline();
    const d = (
      await a
        .post('/deals')
        .send({ title: 'Licencias', amount: 1234.5, currency: 'usd' })
        .expect(201)
    ).body;
    expect(d).toMatchObject({
      title: 'Licencias',
      amount: '1234.5',
      currency: 'USD',
      probability: 10,
      version: 1,
    });
    expect(d.stage.name).toBe('Prospecto');
    await a.post('/deals').send({ title: 'x', amount: '12.345', currency: 'USD' }).expect(400);
    await a.post('/deals').send({ title: 'x', amount: -1, currency: 'USD' }).expect(400);
    await a.post('/deals').send({ title: 'x', currency: 'ZZZ' }).expect(400);
    await a
      .post('/deals')
      .send({ title: 'x', currency: 'USD', expectedCloseDate: 'mañana' })
      .expect(400);
    const dated = await a
      .post('/deals')
      .send({ title: 'f', currency: 'EUR', expectedCloseDate: '2027-01-31' })
      .expect(201);
    expect(dated.body.expectedCloseDate).toMatch(/^2027-01-31/);
  });

  it('PATCH /deals/:id/stage mueve, ajusta probabilidad y cierre, y crea una Activity automática', async () => {
    const a = h.as(admin);
    const p = await pipeline();
    const won = p.stages.find((s) => s.kind === 'WON');
    const deal = (
      await a.post('/deals').send({ title: 'Cerrar', amount: 100, currency: 'USD' }).expect(201)
    ).body;

    const moved = await a
      .patch(`/deals/${deal.id}/stage`)
      .send({ stageId: won?.id, version: 1 })
      .expect(200);
    expect(moved.body).toMatchObject({ version: 2, probability: 100 });
    expect(moved.body.stage.name).toBe('Ganado');
    expect(moved.body.closedAt).not.toBeNull();

    const acts = (await a.get(`/activities?dealId=${deal.id}`)).body.items;
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      type: 'NOTE',
      system: true,
      subject: 'Etapa: Prospecto → Ganado',
    });
    expect(acts[0].completedAt).not.toBeNull();

    const reopened = await a
      .patch(`/deals/${deal.id}/stage`)
      .set('If-Match', '2')
      .send({ stageId: p.stages[1]?.id })
      .expect(200);
    expect(reopened.body.closedAt).toBeNull();
    await a
      .patch(`/deals/${deal.id}/stage`)
      .set('If-Match', '3')
      .send({ stageId: p.stages[1]?.id })
      .expect(200);
    expect((await a.get(`/activities?dealId=${deal.id}`)).body.items).toHaveLength(2);

    await a
      .patch(`/deals/${deal.id}/stage`)
      .send({ stageId: p.stages[0]?.id, version: 1 })
      .expect(409);
    await a.patch(`/deals/${deal.id}/stage`).send({ stageId: p.stages[0]?.id }).expect(428);
    await a.patch(`/deals/${deal.id}/stage`).send({ stageId: NIL, version: 4 }).expect(422);
    await a.patch(`/deals/${NIL}/stage`).send({ stageId: p.stages[0]?.id, version: 1 }).expect(404);
  });

  it('mover con la misma versión desde dos clientes: uno gana y el otro recibe 409', async () => {
    const a = h.as(admin);
    const p = await pipeline();
    const deal = (await a.post('/deals').send({ title: 'Carrera', currency: 'USD' }).expect(201))
      .body;
    const [r1, r2] = await Promise.all([
      a.patch(`/deals/${deal.id}/stage`).send({ stageId: p.stages[1]?.id, version: 1 }),
      a.patch(`/deals/${deal.id}/stage`).send({ stageId: p.stages[2]?.id, version: 1 }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(await h.prisma.activity.count({ where: { dealId: deal.id, system: true } })).toBe(1);
  });

  it('listado con filtros, orden por monto decimal y tablero kanban', async () => {
    const a = h.as(admin);
    const p = await pipeline();
    const company = (await a.post('/companies').send({ name: 'Acme' }).expect(201)).body;
    const amounts = [500, 20, 1500.25, 3];
    for (const [i, amount] of amounts.entries()) {
      await a
        .post('/deals')
        .send({
          title: `Deal ${i}`,
          amount,
          currency: i === 3 ? 'EUR' : 'USD',
          companyId: i < 2 ? company.id : undefined,
          stageId: p.stages[i % 2]?.id,
        })
        .expect(201);
    }
    const asc = (await a.get('/deals?sort=amount&limit=3')).body;
    expect(asc.items.map((d: { amount: string }) => Number(d.amount))).toEqual([3, 20, 500]);
    const page2 = (await a.get(`/deals?sort=amount&limit=3&cursor=${asc.nextCursor}`)).body;
    expect(page2.items.map((d: { amount: string }) => Number(d.amount))).toEqual([1500.25]);
    expect((await a.get(`/deals?companyId=${company.id}`)).body.items).toHaveLength(2);
    expect((await a.get('/deals?currency=EUR')).body.items).toHaveLength(1);
    expect((await a.get('/deals?status=open')).body.items).toHaveLength(4);
    expect((await a.get('/deals?status=won')).body.items).toHaveLength(0);
    expect((await a.get('/deals?q=deal 2')).body.items).toHaveLength(1);

    const board = (await a.get('/deals/board')).body;
    expect(board.pipeline.id).toBe(p.id);
    expect(board.columns).toHaveLength(6);
    expect(board.columns[0].count).toBe(2);
    expect(board.columns[0].deals).toHaveLength(2);
    expect((await a.get(`/deals/board?pipelineId=${p.id}&q=deal 3`)).body.columns[1].count).toBe(1);
  });

  it('board sin pipelines: 404; crear deal sin pipeline: 422', async () => {
    const a = h.as(admin);
    await a.get('/deals/board').expect(404);
    await a.post('/deals').send({ title: 'x', currency: 'USD' }).expect(422);
  });

  it('actualiza deal (owner, monto) y borrado lógico', async () => {
    const a = h.as(admin);
    await pipeline();
    const d = (await a.post('/deals').send({ title: 'Edit', currency: 'USD' }).expect(201)).body;
    const upd = await a
      .patch(`/deals/${d.id}`)
      .send({ amount: '99.90', ownerId: 'otra-persona', version: 1 })
      .expect(200);
    expect(upd.body).toMatchObject({ amount: '99.9', ownerId: 'otra-persona', version: 2 });
    await a.patch(`/deals/${d.id}`).send({ title: 'viejo', version: 1 }).expect(409);
    await a.delete(`/deals/${d.id}`).expect(428);
    await a.delete(`/deals/${d.id}`).set('If-Match', '2').expect(204);
    await a.get(`/deals/${d.id}`).expect(404);
  });
});

describe('actividades', () => {
  it('completar inline, filtros vencidas y rango, timeline de empresa y 409', async () => {
    const a = h.as(admin);
    const company = (await a.post('/companies').send({ name: 'Acme' }).expect(201)).body;
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const overdue = (
      await a
        .post('/activities')
        .send({ type: 'CALL', subject: 'Vencida', dueAt: past, companyId: company.id })
        .expect(201)
    ).body;
    await a
      .post('/activities')
      .send({ type: 'MEETING', subject: 'Futura', dueAt: future })
      .expect(201);
    await a.post('/activities').send({ type: 'NOTE', subject: 'Sin fecha' }).expect(201);
    await a.post('/activities').send({ type: 'TASK', subject: 'x', dueAt: 'ayer' }).expect(400);
    await a.post('/activities').send({ type: 'OTHER', subject: 'x' }).expect(400);

    const subjects = (r: { body: { items: { subject: string }[] } }) =>
      r.body.items.map((i) => i.subject);
    expect(subjects(await a.get('/activities?overdue=true'))).toEqual(['Vencida']);
    const to = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const from = new Date().toISOString();
    expect(
      subjects(
        await a.get(
          `/activities?dueFrom=${encodeURIComponent(from)}&dueTo=${encodeURIComponent(to)}`,
        ),
      ),
    ).toEqual(['Futura']);
    expect(subjects(await a.get('/activities?sort=dueAt&completed=false'))).toEqual([
      'Vencida',
      'Futura',
    ]);
    expect((await a.get('/activities?type=NOTE')).body.items).toHaveLength(1);
    expect((await a.get('/activities?q=venc')).body.items).toHaveLength(1);

    const done = await a
      .patch(`/activities/${overdue.id}`)
      .send({ completed: true, version: 1 })
      .expect(200);
    expect(done.body.completedAt).not.toBeNull();
    expect((await a.get('/activities?overdue=true')).body.items).toHaveLength(0);
    expect((await a.get('/activities?completed=true')).body.items).toHaveLength(1);
    await a.patch(`/activities/${overdue.id}`).send({ completed: false, version: 1 }).expect(409);
    const reopened = await a
      .patch(`/activities/${overdue.id}`)
      .send({ completed: false, version: 2 })
      .expect(200);
    expect(reopened.body.completedAt).toBeNull();

    expect((await a.get(`/companies/${company.id}/timeline`).expect(200)).body.items).toHaveLength(
      1,
    );
    await a.delete(`/activities/${overdue.id}`).expect(428);
    await a.delete(`/activities/${overdue.id}`).set('If-Match', '3').expect(204);
    await a.get(`/activities/${overdue.id}`).expect(404);
    expect((await a.get('/activities?system=false')).body.items).toHaveLength(2);
  });
});

describe('dashboard', () => {
  it('KPIs: pipeline por etapa, ponderado por moneda, ganados del mes y vencidas', async () => {
    const a = h.as(admin);
    const p = await pipeline();
    const stage = (name: string) => p.stages.find((s) => s.name === name)?.id;
    const create = (title: string, amount: number, currency: string, stageName: string) =>
      a
        .post('/deals')
        .send({ title, amount, currency, stageId: stage(stageName) })
        .expect(201);
    await create('A', 1000, 'USD', 'Prospecto');
    await create('B', 2000.5, 'USD', 'Propuesta');
    await create('C', 500, 'EUR', 'Negociación');
    await create('D', 700, 'USD', 'Ganado');
    await create('E', 300, 'USD', 'Perdido');
    await a
      .post('/activities')
      .send({
        type: 'TASK',
        subject: 'Atrasada',
        dueAt: new Date(Date.now() - 3_600_000).toISOString(),
      })
      .expect(201);

    const res = await a.get('/dashboard').expect(200);
    expect(res.body.pipeline.id).toBe(p.id);
    const byName = Object.fromEntries(res.body.stages.map((s: { name: string }) => [s.name, s]));
    expect(byName.Prospecto).toMatchObject({
      count: 1,
      amounts: [{ currency: 'USD', amount: '1000.00' }],
    });
    expect(res.body.openDeals).toBe(3);
    expect(res.body.weighted).toEqual([
      { currency: 'EUR', amount: '400.00' },
      { currency: 'USD', amount: '1300.30' },
    ]);
    expect(res.body.wonThisMonth).toEqual({
      count: 1,
      amounts: [{ currency: 'USD', amount: '700.00' }],
    });
    expect(res.body.overdueActivities).toBe(1);
    await h.as(viewer).get('/dashboard').expect(200);
    await h
      .as(h.user('nodeals', ['crm:contacts.read']))
      .get('/dashboard')
      .expect(403);
  });

  it('sin pipelines devuelve el esqueleto vacío', async () => {
    const res = await h.as(admin).get('/dashboard').expect(200);
    expect(res.body).toMatchObject({
      pipeline: null,
      stages: [],
      openDeals: 0,
      overdueActivities: 0,
    });
  });
});
