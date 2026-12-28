// AF-11 · Datos de demo: se cargan, se pueden usar de principio a fin y nunca pisan una base real.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assertSeedAllowed, demoEmails, seed } from '../../scripts/seed.js';
import { demoStudiosPresent } from '../../src/domain/demo.js';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { testDeps, testStudio } from '../helpers.js';

const deps = await testDeps();
const DEMO_PASSWORD = 'contraseña-de-demo-de-prueba';
let server: http.Server;
let base = '';

before(async () => {
  await seed(deps.store, deps.pdfs, DEMO_PASSWORD);
  const config = { ...readConfig({}), demo: true, publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('datos de demo (AF-11)', () => {
  it('carga dos estudios con clientes y consentimientos firmados', async () => {
    const studios = await deps.store.listStudios();
    assert.deepEqual(studios.map((s) => s.slug).sort(), ['aguja-fina', 'lumiere-estetica']);
    for (const s of studios) assert.ok((await deps.store.consentsOf(s.id)).length > 0);
  });

  it('se puede entrar al panel de la demo y verificar un consentimiento sembrado', async () => {
    const login = await fetch(`${base}/panel/login`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email: 'dueno@agujafina.example', password: DEMO_PASSWORD }).toString(),
    });
    assert.equal(login.status, 303);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const studio = await deps.store.studioBySlug('aguja-fina');
    assert.ok(studio);
    const [consent] = await deps.store.consentsOf(studio.id);
    assert.ok(consent);
    const page = await (await fetch(`${base}/panel/consentimientos/${consent.id}?verificar=1`, { headers: { Cookie: cookie } })).text();
    assert.match(page, /Íntegro/);
  });

  it('se niega a ejecutarse fuera del modo demo', async () => {
    await assert.rejects(assertSeedAllowed({ demo: false }, deps.store), /DEMO_DATA=true/);
    await assertSeedAllowed({ demo: true }, deps.store);
  });

  it('se niega si la base tiene algún estudio que no es de la demo', async () => {
    await deps.store.saveStudio(testStudio({ id: 'st_real', slug: 'estudio-real' }));
    await assert.rejects(assertSeedAllowed({ demo: true }, deps.store), /no son de la demo/);
  });

  it('detecta los estudios de la demo para que no lleguen a producción', async () => {
    assert.deepEqual((await demoStudiosPresent(deps.store)).sort(), ['aguja-fina', 'lumiere-estetica']);
    assert.equal((await demoEmails(deps.store)).length, 3);
  });

  it('no hay ninguna contraseña fija de demo en el código', async () => {
    const fs = await import('node:fs');
    const files = ['src', 'scripts'].flatMap((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith('.ts')).map((f) => `${f.parentPath}/${f.name}`));
    for (const f of files) assert.ok(!fs.readFileSync(f, 'utf8').includes('demo' + '1234'), f);
  });
});
