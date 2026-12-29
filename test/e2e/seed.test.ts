// AF-11 · Datos de demostración: se cargan, se pueden usar de principio a fin y nunca pisan una base real.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { assertSeedAllowed, demoEmails, seed } from '../../scripts/seed.js';
import { demoStudiosPresent } from '../../src/domain/demo.js';
import type { Studio } from '../../src/domain/types.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { testStudio } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
let studio: Studio;
const DEMO_PASSWORD = 'contraseña-de-demo-de-prueba';

before(async () => {
  app = await startApp({ config: { demo: true }, demoEmails: ['dueno@agujafina.example', 'equipo@agujafina.example'] });
  await seed(app.deps, DEMO_PASSWORD);
  studio = (await app.deps.store.studioBySlug('aguja-fina')) as Studio;
});
after(() => app.close());

describe('datos de demostración (AF-11)', () => {
  it('sale un estudio con gente en todos los estados, según los servicios del perfil', async () => {
    assert.deepEqual((await app.deps.store.listStudios()).map((s) => s.slug), ['aguja-fina']);
    const consents = await app.deps.store.consentsOf(studio.id);
    assert.deepEqual([...new Set(consents.map((c) => c.status))].sort(), ['en_curso', 'listo', 'pendiente', 'revocado', 'terminado']);
    assert.deepEqual([...new Set(consents.map((c) => c.service))].sort(), ['laser', 'piercing', 'tatuaje']);
    assert.ok(consents.some((c) => c.represented === 'menor') && consents.some((c) => c.lang === 'ca'));
    assert.equal((await app.deps.store.eventsOfKind(studio.id, 'reaccion')).length, 1);
  });

  it('todo lo sembrado pasa la verificación, porque se ha hecho por los mismos pasos que en el estudio', async () => {
    for (const c of await app.deps.store.consentsOf(studio.id)) {
      const report = await verifyConsent(app.deps, c);
      assert.ok(report.ok, `${c.signerName}: ${JSON.stringify(report.checks.filter((x) => x.result === 'mal'))}`);
    }
  });

  it('se puede entrar al panel de la demo y ver a su gente', async () => {
    assert.ok((await app.text('/panel/login')).includes('dueno@agujafina.example'));
    const res = await app.form('/panel/login', { email: 'dueno@agujafina.example', password: DEMO_PASSWORD });
    assert.equal(res.status, 303);
    app.as(cookieOf(res));
    const page = await app.text('/panel');
    assert.ok(page.includes('Pau Grau Soler') && page.includes('Laura Puig Serra'));
    for (const p of ['/panel/consentimientos', '/panel/registro', '/panel/cumpleanos', '/panel/correos']) await app.text(p);
    const [consent] = await app.deps.store.consentsOf(studio.id);
    assert.ok((await app.text(`/panel/consentimientos/${consent?.id}?verificar=1`)).includes('No se ha cambiado nada'));
    app.as('');
  });

  it('la portada de la demo enlaza sus estudios', async () => {
    assert.ok((await app.text('/')).includes('href="/s/aguja-fina"'));
  });

  it('se niega a ejecutarse fuera del modo demo', async () => {
    await assert.rejects(assertSeedAllowed({ demo: false }, app.deps.store), /DEMO_DATA=true/);
    await assertSeedAllowed({ demo: true }, app.deps.store);
  });

  it('se niega si la base tiene algún estudio que no es de la demo', async () => {
    await app.deps.store.saveStudio(testStudio({ id: 'st_real', slug: 'estudio-real' }));
    await assert.rejects(assertSeedAllowed({ demo: true }, app.deps.store), /no son de la demo/);
  });

  it('detecta los estudios de la demo para que no lleguen a producción', async () => {
    assert.deepEqual(await demoStudiosPresent(app.deps.store), ['aguja-fina', 'equipo@anax.example']);
    assert.deepEqual((await demoEmails(app.deps.store)).sort(), ['dueno@agujafina.example', 'equipo@agujafina.example']);
  });

  it('no hay ninguna contraseña fija de demo en el código', () => {
    const files = ['src', 'scripts', 'negocio'].flatMap((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith('.ts')).map((f) => `${f.parentPath}/${f.name}`));
    assert.ok(files.length > 50);
    for (const f of files) assert.ok(!fs.readFileSync(f, 'utf8').includes('demo' + '1234'), f);
  });
});
