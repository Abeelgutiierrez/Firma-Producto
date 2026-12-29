// AF-45 · Una sola web para todos: ANAX da de alta los negocios y su acceso, y cada uno ve solo lo suyo. Solo datos ficticios.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { giveAccess } from '../../src/domain/studios.js';
import { textsVersion } from '../../src/domain/texts.js';
import type { Studio } from '../../src/domain/types.js';
import { newAnaxUser, TEMPORARY_DAYS } from '../../src/domain/users.js';
import { fakeDni, minorBody, review, TEST_PASSWORD, TEST_PROFILE, validBody, work } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';
import { csrfToken } from '../../src/http/csrf.js';

let app: TestApp;
let anax = '';
const ANAX = 'equipo@anax.example';
const OWN = 'propia-y-larga-123';
const today = new Date().toISOString().slice(0, 10);

const anaxCookie = (res: Response): string => /anax_sid=[^;]*/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '';
/** Formulario del área de ANAX, con su token. */
const send = (p: string, data: FormData = {}, cookie = anax): Promise<Response> =>
  app.form(p, { ...data, _csrf: csrfToken(cookie.replace('anax_sid=', '')) }, { Cookie: cookie });
const page = async (p: string, cookie = anax): Promise<string> => {
  const res = await app.req(p, { headers: { Cookie: cookie } });
  assert.equal(res.status, 200, p);
  return res.text();
};
const passwordIn = (html: string): string => /<code>([a-z0-9-]{14})<\/code>/.exec(html)?.[1] ?? '';
const enter = (email: string, password: string): Promise<Response> => { app.as(''); return app.form('/panel/login', { email, password }); };
const signup = (n: string, over: FormData = {}): FormData => ({
  ownerName: `Dueña ${n}`, ownerEmail: `duena@${n}.example`, name: `Estudio ${n}`, slug: '', color: '#3a332e', 'services[]': ['tatuaje', 'piercing'],
  artists: 'Artista Uno\nArtista Dos', legalName: 'Titular Ficticio, S.L.', cif: 'b00000000', authorization: 'PROVA-1', address: 'Calle Falsa, 2', city: '00000 Ciudad', phone: '900000002', email: `hola@${n}.example`, ...over,
});
const contract = { version: 'DPA-PRUEBA', acceptedBy: 'Dueña Ficticia', date: today, signed: 'on', texts: 'on' };

interface Business { studio: Studio; cookie: string }
/** El recorrido entero: alta, acceso, primera entrada con contraseña propia y contrato. */
async function open(name: string, over: FormData = {}): Promise<Business> {
  const made = await send('/anax/negocios/nuevo', signup(name, over));
  const html = await made.text();
  assert.equal(made.status, 200, html);
  const password = passwordIn(html);
  assert.ok(password && html.includes('https://firma.example/panel') && html.includes(`duena@${name}.example`));

  const first = await enter(`duena@${name}.example`, password);
  assert.equal(first.status, 303);
  app.as(cookieOf(first));
  for (const p of ['/panel', '/panel/clientes', '/panel/ajustes']) assert.equal((await app.req(p)).headers.get('location'), '/panel/cuenta', p);
  assert.match(await app.text('/panel/cuenta'), /Cambia la contraseña para empezar/);
  const changed = await app.post('/panel/cuenta/contrasena', { current: password, password: OWN, repeat: OWN });
  assert.equal(changed.status, 303);
  const cookie = cookieOf(changed);
  app.as(cookie);
  assert.match(await app.text('/panel'), /todavía no recibe firmas/);
  assert.equal((await enter(`duena@${name}.example`, password)).status, 401, 'la provisional ya no vale');

  const studio = await app.deps.store.studioBySlug(`estudio-${name}`);
  assert.ok(studio);
  assert.equal((await app.req(`/s/${studio.slug}`)).status, 404, 'cerrado hasta el contrato');
  assert.equal((await send(`/anax/negocios/${studio.id}/contrato`, contract)).status, 303);
  const now = await app.deps.store.studioById(studio.id);
  assert.ok(now?.status === 'activo' && now.dpa?.version === 'DPA-PRUEBA' && now.textsApproved === textsVersion(TEST_PROFILE));
  return { studio: now, cookie };
}

before(async () => {
  app = await startApp();
  await app.deps.store.saveAnaxUser(newAnaxUser({ email: ANAX, name: 'Persona de ANAX', password: TEST_PASSWORD, until: null }));
  const res = await app.form('/anax/entrar', { email: ANAX, password: TEST_PASSWORD });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Strict; Path=\/anax/);
  anax = anaxCookie(res);
});
after(() => app.close());

describe('entrar en el área de ANAX', () => {
  it('no se entra sin sesión, ni con la de un estudio, ni al revés', async () => {
    for (const p of ['/anax', '/anax/negocios/nuevo', `/anax/negocios/${app.studio.id}`, '/anax/cuenta']) {
      assert.equal((await app.req(p)).headers.get('location'), '/anax/entrar', p);
    }
    const owner = await app.login('dueño');
    assert.equal((await app.req('/anax')).headers.get('location'), '/anax/entrar');
    assert.equal((await app.req('/anax', { headers: { Cookie: owner.replace('sid=', 'anax_sid=') } })).headers.get('location'), '/anax/entrar');
    assert.equal((await app.req('/panel', { headers: { Cookie: anax.replace('anax_sid=', 'sid=') } })).headers.get('location'), '/panel/login');
    app.as('');
    const { email } = await app.user('dueño');
    assert.equal((await app.form('/anax/entrar', { email, password: TEST_PASSWORD })).status, 401, 'la cuenta de un estudio no vale');
    assert.equal((await app.form('/panel/login', { email: ANAX, password: TEST_PASSWORD })).status, 401, 'la de ANAX no abre ningún panel');
  });

  it('ningún envío vale sin su token ni desde otra web', async () => {
    const before = (await app.deps.store.listStudios()).length;
    assert.equal((await app.form('/anax/negocios/nuevo', signup('sin-token'), { Cookie: anax })).status, 403);
    assert.equal((await app.form('/anax/negocios/nuevo', signup('ajeno'), { Cookie: anax, Origin: 'https://otra.example' })).status, 403);
    assert.equal((await app.deps.store.listStudios()).length, before);
  });

  it('bloquea la cuenta tras varios fallos, cambia la contraseña y cierra la sesión', async () => {
    await app.deps.store.saveAnaxUser(newAnaxUser({ email: 'otra@anax.example', name: 'Otra', password: TEST_PASSWORD, until: new Date(Date.now() + 1000000).toISOString() }));
    const cookie = anaxCookie(await app.form('/anax/entrar', { email: 'otra@anax.example', password: TEST_PASSWORD }));
    assert.equal((await app.req('/anax', { headers: { Cookie: cookie } })).headers.get('location'), '/anax/cuenta', 'con la provisional, primero la suya');
    assert.equal((await send('/anax/cuenta', { current: 'mal', password: OWN, repeat: OWN }, cookie)).status, 422);
    const changed = await send('/anax/cuenta', { current: TEST_PASSWORD, password: OWN, repeat: OWN }, cookie);
    const next = anaxCookie(changed);
    await page('/anax', next);
    assert.equal((await app.req('/anax', { headers: { Cookie: cookie } })).status, 303, 'la sesión anterior se cierra');
    assert.equal((await send('/anax/salir', {}, next)).status, 303);
    assert.equal((await app.req('/anax', { headers: { Cookie: next } })).status, 303);
    for (let i = 0; i < 5; i++) await app.form('/anax/entrar', { email: 'otra@anax.example', password: 'mal' });
    assert.equal((await app.form('/anax/entrar', { email: 'otra@anax.example', password: OWN })).status, 429);
    await app.deps.db.query('DELETE FROM rate_limits');
  });
});

describe('dos negocios en la misma web', () => {
  let a: Business;
  let b: Business;

  it('el alta revisa los datos y no crea nada a medias', async () => {
    const before = (await app.deps.store.listStudios()).length;
    const cases: Array<[FormData, RegExp]> = [
      [{ name: '' }, /Falta el nombre/], [{ ownerEmail: 'mal' }, /no es válido/], [{ slug: app.studio.slug }, /Ya hay un estudio/],
      [{ ownerEmail: (await app.user('dueño')).email }, /ya tiene una cuenta/], [{ 'services[]': [] }, /Elige al menos un servicio/],
    ];
    for (const [over, message] of cases) {
      const res = await send('/anax/negocios/nuevo', signup('x', over));
      const html = await res.text();
      assert.equal(res.status, 422);
      assert.match(html, message);
      assert.equal(passwordIn(html), '');
    }
    assert.match(await (await send('/anax/negocios/nuevo', signup('<b>x', { slug: 'MAL MAL' }))).text(), /Dueña &lt;b&gt;x/, 'escapa lo escrito');
    assert.equal((await app.deps.store.listStudios()).length, before);
  });

  it('ANAX da el acceso, cada uno pone su contraseña y se abre con el contrato', async () => {
    a = await open('norte');
    b = await open('sur', { adultsOnly: 'on' });
    assert.deepEqual([a.studio.adultsOnly, b.studio.adultsOnly], [false, true]);
    assert.deepEqual([a.studio.artists, a.studio.cif, a.studio.color], [['Artista Uno', 'Artista Dos'], 'B00000000', '#3a332e']);
    const list = await page('/anax');
    assert.ok(list.includes('Estudio norte') && list.includes('Estudio sur'));
  });

  it('la misma persona firma en los dos y cada uno guarda la suya', async () => {
    app.as('');
    const body = (name: string): Record<string, unknown> => validBody({ firstName: name, document: fakeDni(5551) });
    const [one, two] = [await app.sign(body('Nora'), a.studio.slug), await app.sign(body('Saray'), b.studio.slug)];
    const { store } = app.deps;
    for (const [mine, id] of [[a, one.id], [b, two.id]] as const) {
      const consent = await store.consentById(id);
      assert.ok(consent && consent.studioId === mine.studio.id);
      await work(app.deps, mine.studio, await review(app.deps, consent));
    }
    for (const [mine, id, other, foreign, name, hidden] of [[a, one.id, b, two.id, 'Nora', 'Saray'], [b, two.id, a, one.id, 'Saray', 'Nora']] as const) {
      app.as(mine.cookie);
      const [client] = await store.clientsOf(mine.studio.id);
      const [theirs] = await store.clientsOf(other.studio.id);
      assert.ok(client && theirs);
      for (const p of ['/panel', '/panel/consentimientos', `/panel/consentimientos?q=${hidden}`, '/panel/clientes', `/panel/clientes?q=${hidden}`, '/panel/registro', '/panel/registro.csv', `/panel/clientes/${client.id}`, `/panel/consentimientos/${id}`]) {
        const html = await app.text(p);
        assert.ok(!html.replaceAll(`value="${hidden}"`, '').replaceAll(`«${hidden}»`, '').includes(hidden), `${p} enseña algo del otro`);
      }
      assert.ok((await app.text('/panel/clientes')).includes(name));
      // Con la dirección exacta de algo del otro, tampoco.
      for (const p of [`/panel/consentimientos/${foreign}`, `/panel/consentimientos/${foreign}/comprobar`, `/panel/consentimientos/${foreign}/sesion`, `/panel/consentimientos/${foreign}/expediente`,
        `/panel/consentimientos/${foreign}/documentos/${foreign}.pdf`, `/panel/clientes/${theirs.id}`, `/panel/clientes/${theirs.id}/editar`, `/panel/clientes/${theirs.id}/datos`, `/panel/clientes/${theirs.id}/borrar`]) {
        assert.equal((await app.req(p)).status, 404, p);
      }
      const [stranger] = await store.usersOf(other.studio.id);
      for (const p of [`/panel/consentimientos/${foreign}/cambios/anular`, `/panel/consentimientos/${foreign}/copia`, `/panel/clientes/${theirs.id}/borrar`, `/panel/clientes/${theirs.id}/editar`, `/panel/usuarios/${stranger?.id ?? ''}/baja`]) {
        assert.equal((await app.post(p, { motivo: 'x', confirmar: 'x' })).status, 404, p);
      }
      assert.equal((await store.consentsOf(mine.studio.id)).length, 1);
    }
  });

  it('cada uno cambia sus ajustes y su equipo sin tocar los del otro', async () => {
    app.as(a.cookie);
    const before = await app.deps.store.studioById(b.studio.id);
    const res = await app.post('/panel/ajustes', { name: 'Norte nuevo', color: '#112233', 'services[]': ['tatuaje'], 'artists[]': ['Persona Norte'], 'does[]': ['0:tatuaje'], adultsOnly: 'on' });
    assert.equal(res.status, 303);
    assert.equal((await app.deps.store.studioById(a.studio.id))?.adultsOnly, true);
    assert.equal((await app.post('/panel/usuarios', { name: 'Empleada Norte', email: 'empleada@norte.example', password: TEST_PASSWORD })).status, 303);
    assert.deepEqual(await app.deps.store.studioById(b.studio.id), before);
    assert.ok(!(await app.text(`/s/${b.studio.slug}`)).includes('Persona Norte'));
    app.as(b.cookie);
    assert.ok(!(await app.text('/panel/usuarios')).includes('empleada@norte.example'));
  });

  it('solo mayores de 18: no firma nadie más joven, ni con su representante', async () => {
    app.as('');
    const res = await app.send(b.studio.slug, minorBody(17));
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(await res.json()), /solo atendemos a mayores de 18/);
    assert.ok((await app.text(`/s/${b.studio.slug}`)).includes('"adultsOnly":true'));
    assert.equal((await app.send(app.studio.slug, minorBody(17))).status, 201, 'los demás, como siempre');
  });

  it('ANAX no ve a los clientes de nadie', async () => {
    for (const p of ['/anax', `/anax/negocios/${a.studio.id}`, `/anax/negocios/${b.studio.id}`]) assert.doesNotMatch(await page(p), /Nora|Saray|Prueba Ficticia|00005551/, p);
  });

  it('una contraseña nueva cierra lo anterior, corrige el correo y queda anotada', async () => {
    const taken = await send(`/anax/negocios/${b.studio.id}/acceso`, { ownerEmail: 'duena@norte.example' });
    assert.equal(taken.status, 422);
    assert.match(await taken.text(), /Ya hay una cuenta con ese correo/);
    const password = passwordIn(await (await send(`/anax/negocios/${b.studio.id}/acceso`, { ownerEmail: 'nueva@sur.example' })).text());
    assert.equal((await app.req('/panel', { headers: { Cookie: b.cookie } })).status, 303, 'su sesión se cierra');
    assert.equal((await enter('nueva@sur.example', OWN)).status, 401);
    assert.equal((await enter('nueva@sur.example', password)).status, 303);
    assert.ok((await app.deps.store.accessLogOf(b.studio.id)).some((l) => l.action === 'restablecer_contrasena' && l.userId === null));
    assert.deepEqual((await app.deps.store.anaxLogOf(b.studio.id)).map((l) => l.action), ['acceso', 'contrato', 'acceso', 'alta']);
    assert.ok(!(await page(`/anax/negocios/${b.studio.id}`)).includes(password), 'no se puede volver a ver');
  });

  it('la contraseña provisional caduca', async () => {
    const [owner] = await app.deps.store.usersOf(b.studio.id);
    assert.ok(owner);
    const old = await giveAccess(app.deps.store, owner, owner.email, new Date(Date.now() - (TEMPORARY_DAYS * 86400000 + 1000)));
    assert.ok('password' in old);
    assert.equal((await enter(owner.email, old.password)).status, 401);
  });

  it('el contrato no se registra a medias, y avisa si cambian los textos', async () => {
    const res = await send(`/anax/negocios/${app.studio.id}/contrato`, { version: 'v', acceptedBy: 'X', date: '2999-01-01' });
    assert.equal(res.status, 422);
    const html = await res.text();
    for (const m of [/el día en que se firmó/, /Sin el contrato firmado/, /Sin su aprobación/]) assert.match(html, m);
    assert.equal((await app.deps.store.studioById(app.studio.id))?.dpa, null);
    await app.deps.store.saveStudio({ ...b.studio, textsApproved: 'otra-version' });
    assert.match(await page(`/anax/negocios/${b.studio.id}`), /textos han cambiado desde que los aprobó/);
  });
});
