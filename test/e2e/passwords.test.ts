// AF-19 · Cambio de contraseña desde «Mi cuenta» y recuperación por correo con enlace de un solo uso.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { hashResetToken, RESET_MINUTES, RESET_SENT } from '../../src/domain/passwords.js';
import type { StudioUser } from '../../src/domain/types.js';
import { TEST_PASSWORD, testUser } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
let owner: StudioUser;
let employee: StudioUser;

before(async () => {
  app = await startApp({ config: { trustProxy: true } });
  owner = await app.user('dueño');
  employee = await app.user('empleado');
});
after(() => app.close());

/** Entra sin cambiar la sesión con la que se hacen las demás peticiones. */
async function login(email: string, password: string): Promise<{ status: number; cookie: string }> {
  const res = await app.form('/panel/login', { email, password }, { Cookie: 'sid=ninguna' });
  return { status: res.status, cookie: cookieOf(res) };
}
async function askReset(email: string, ip = '127.0.0.1'): Promise<Response> {
  const res = await app.form('/panel/recuperar', { email }, { 'X-Forwarded-For': ip });
  await app.idle();
  return res;
}
const opens = async (cookie: string): Promise<boolean> => (await app.req('/panel', { headers: { Cookie: cookie } })).status === 200;

describe('cambio de contraseña (AF-19)', () => {
  it('una empleada la cambia desde «Mi cuenta» pidiendo la actual, y se cierran sus otras sesiones', async () => {
    const other = await login(employee.email, TEST_PASSWORD);
    const here = await login(employee.email, TEST_PASSWORD);
    app.as(here.cookie);
    await app.text('/panel/cuenta');
    const change = (current: string, password: string, repeat = password): Promise<Response> => app.post('/panel/cuenta/contrasena', { current, password, repeat });
    const cases: Array<[string, string, string, RegExp]> = [
      ['no-es-esta-clave', 'nueva-clave-ficticia', 'nueva-clave-ficticia', /actual no es correcta/],
      [TEST_PASSWORD, 'nueva-clave-ficticia', 'otra-cosa-distinta', /no coinciden/],
      [TEST_PASSWORD, 'corta', 'corta', /al menos 10 caracteres/],
      [TEST_PASSWORD, TEST_PASSWORD, TEST_PASSWORD, /distinta de la actual/],
    ];
    for (const [current, password, repeat, message] of cases) {
      const res = await change(current, password, repeat);
      assert.equal(res.status, 422);
      assert.match(await res.text(), message);
    }
    const ok = await change(TEST_PASSWORD, 'nueva-clave-ficticia');
    assert.equal(ok.headers.get('location'), '/panel/cuenta?msg=contrasena');
    const fresh = cookieOf(ok);
    assert.ok(fresh && fresh !== here.cookie);
    // Las sesiones anteriores (incluida la de este dispositivo) se cierran; la nueva sirve.
    assert.deepEqual([await opens(other.cookie), await opens(here.cookie), await opens(fresh)], [false, false, true]);
    assert.equal((await login(employee.email, TEST_PASSWORD)).status, 401);
    assert.equal((await login(employee.email, 'nueva-clave-ficticia')).status, 303);
    assert.ok((await app.deps.store.accessLogFor(app.studio.id, employee.id)).some((e) => e.action === 'cambiar_contrasena'));
    app.as('');
  });

  it('sin token CSRF no se cambia', async () => {
    const { cookie } = await login(owner.email, TEST_PASSWORD);
    const data = { current: TEST_PASSWORD, password: 'otra-clave-ficticia', repeat: 'otra-clave-ficticia' };
    assert.equal((await app.form('/panel/cuenta/contrasena', data, { Cookie: cookie })).status, 403);
    assert.equal((await login(owner.email, TEST_PASSWORD)).status, 303);
  });
});

describe('recuperación por correo (AF-19)', () => {
  it('responde lo mismo exista o no la cuenta, y solo envía si existe', async () => {
    const before = app.mailer.sent.length;
    const unknown = await askReset('nadie@inexistente.example', '198.51.100.1');
    const known = await askReset(owner.email, '198.51.100.1');
    assert.deepEqual([unknown.status, known.status], [200, 200]);
    const [a, b] = [await unknown.text(), await known.text()];
    assert.ok(a.includes(RESET_SENT));
    assert.equal(a, b);
    assert.equal(app.mailer.sent.length, before + 1);
    assert.equal(app.mailer.last.to, owner.email);
  });

  it('el enlace sirve una sola vez, cierra las sesiones y deja entrar con la nueva', async () => {
    const session = await login(owner.email, TEST_PASSWORD);
    await askReset(owner.email, '198.51.100.2');
    const link = app.mailer.link('restablecer');
    const token = link.split('/').pop() ?? '';
    // Solo el hash en la base; el correo guardado no lleva el enlace.
    const rows = await app.deps.db.query<{ token_hash: string }>('SELECT token_hash FROM password_resets');
    assert.ok(rows.some((r) => r.token_hash === hashResetToken(token)) && rows.every((r) => r.token_hash !== token));
    const stored = (await app.deps.store.mailsOf(app.studio.id, {})).rows.find((m) => m.kind === 'recuperacion');
    assert.ok(stored && !stored.html.includes(token) && stored.clientId === null);
    assert.ok((await app.text(link)).includes(owner.name));
    const save = (password: string): Promise<Response> => app.form(link, { password, repeat: password });
    assert.equal((await save('corta')).status, 422);
    const done = await save('recuperada-ficticia');
    assert.equal(done.headers.get('location'), '/panel/login?msg=restablecida');
    assert.ok((await app.text('/panel/login?msg=restablecida')).includes('Contraseña guardada'));
    assert.equal(await opens(session.cookie), false);
    assert.equal((await login(owner.email, 'recuperada-ficticia')).status, 303);
    // Segundo uso: no vale.
    assert.equal((await app.req(link)).status, 410);
    assert.equal((await save('otra-mas-ficticia')).status, 410);
    assert.ok((await app.deps.store.accessLogFor(app.studio.id, owner.id)).some((e) => e.action === 'restablecer_contrasena'));
  });

  it('caduca a la hora, y un token inventado no sirve', async () => {
    await askReset(employee.email, '198.51.100.3');
    const link = app.mailer.link('restablecer');
    await app.deps.db.query('UPDATE password_resets SET expires_at = $2 WHERE token_hash = $1', [hashResetToken(link.split('/').pop() ?? ''), new Date(Date.now() - 1000).toISOString()]);
    assert.equal((await app.req(link)).status, 410);
    assert.equal((await app.req(`/panel/restablecer/${'B'.repeat(43)}`)).status, 410);
    assert.equal(RESET_MINUTES, 60);
  });

  it('limita las solicitudes por correo (sin delatarlo) y por IP', async () => {
    const before = app.mailer.sent.length;
    for (let i = 0; i < 5; i++) assert.equal((await askReset(employee.email, `203.0.113.${i + 10}`)).status, 200);
    // Ya se envió uno en la prueba anterior: solo salen 2 más (3 por hora), el resto se ignora en silencio.
    assert.equal(app.mailer.sent.length, before + 2);
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) last = await askReset(`otro${i}@inexistente.example`, '192.0.2.99');
    assert.equal(last?.status, 429);
  });

  it('una cuenta dada de baja no recibe enlace', async () => {
    const off = { ...testUser(app.studio, 'empleado', 'baja@estudio.example'), active: false };
    await app.deps.store.saveUser(off);
    const before = app.mailer.sent.length;
    await askReset(off.email, '198.51.100.4');
    assert.equal(app.mailer.sent.length, before);
  });
});
