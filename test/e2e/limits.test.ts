// AF-20 · Límite de intentos (en la base) y protección CSRF del panel.
import assert from 'node:assert/strict';
import type http from 'node:http';
import { after, before, describe, it } from 'node:test';
import type { StudioUser } from '../../src/domain/types.js';
import { clientIp } from '../../src/http/http.js';
import { RateLimiter, RULES } from '../../src/http/rate-limit.js';
import { csrfBody, TEST_PASSWORD, testDeps } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

let app: TestApp;
let owner: StudioUser;
let now = new Date('2026-12-22T10:00:00Z');

/** Cada prueba usa su propia IP (la app confía en el proxy: TRUST_PROXY=true). */
const from = (ip: string, extra: Record<string, string> = {}): Record<string, string> => ({ 'X-Forwarded-For': ip, ...extra });
const tryLogin = (ip: string, password: string, email = owner.email): Promise<Response> => app.form('/panel/login', { email, password }, from(ip));
async function login(ip: string): Promise<string> {
  const res = await tryLogin(ip, TEST_PASSWORD);
  assert.equal(res.status, 303);
  return cookieOf(res);
}

before(async () => {
  // El reloj del limitador es de la prueba, para no esperar un cuarto de hora de verdad.
  const { db } = await testDeps();
  app = await startApp({ config: { trustProxy: true }, limiter: new RateLimiter(db, () => now) });
  owner = await app.user('dueño');
});
after(() => app.close());

describe('límite de intentos (AF-20)', () => {
  it('bloquea una cuenta tras 5 fallos, aunque luego acierte, y se libera al pasar la ventana', async () => {
    for (let i = 0; i < RULES.loginEmail.limit; i++) assert.equal((await tryLogin(`10.0.1.${i}`, 'contraseña-mala')).status, 401);
    const blocked = await tryLogin('10.0.1.99', TEST_PASSWORD);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.match(await blocked.text(), /Demasiados intentos/);
    // Otra cuenta desde la misma IP no se ve afectada.
    assert.equal((await tryLogin('10.0.1.99', 'x', 'otra@estudio.example')).status, 401);
    now = new Date(now.getTime() + RULES.loginEmail.windowSec * 1000 + 1000);
    assert.equal((await tryLogin('10.0.1.99', TEST_PASSWORD)).status, 303);
  });

  it('un acceso correcto pone a cero los fallos de la cuenta', async () => {
    for (const ip of ['10.0.2.1', '10.0.2.2']) {
      for (let i = 0; i < RULES.loginEmail.limit - 1; i++) await tryLogin(ip, 'mala');
      await login(ip);
    }
  });

  it('limita los intentos de acceso por IP', async () => {
    for (let i = 0; i < RULES.loginIp.limit; i++) assert.notEqual((await tryLogin('10.0.3.1', 'x', `u${i}@x.example`)).status, 429);
    assert.equal((await tryLogin('10.0.3.1', 'x', 'otro@x.example')).status, 429);
    assert.equal((await tryLogin('10.0.3.2', 'x', 'otro@x.example')).status, 401);
  });

  it('limita los envíos del formulario público por IP', async () => {
    const send = (): Promise<Response> => app.send(app.studio.slug, {}, from('10.0.4.1'));
    for (let i = 0; i < RULES.consentIp.limit; i++) assert.equal((await send()).status, 422);
    const res = await send();
    assert.equal(res.status, 429);
    assert.match((await res.json() as { error: string }).error, /Demasiados intentos/);
  });

  it('también limita los intentos de adivinar la contraseña actual desde «Mi cuenta»', async () => {
    app.as(await login('10.0.8.1'));
    const change = (current: string): Promise<Response> => app.post('/panel/cuenta/contrasena', { current, password: 'nueva-clave-ficticia', repeat: 'nueva-clave-ficticia' });
    for (let i = 0; i < RULES.loginEmail.limit; i++) assert.equal((await change('no-es-esta')).status, 422);
    assert.equal((await change(TEST_PASSWORD)).status, 429);
    now = new Date(now.getTime() + RULES.loginEmail.windowSec * 1000 + 1000);
    app.as('');
  });

  it('la IP sale de la última entrada de X-Forwarded-For solo detrás del proxy', () => {
    const req = { headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }, socket: { remoteAddress: '::ffff:172.18.0.2' } } as unknown as http.IncomingMessage;
    assert.equal(clientIp(req, true), '203.0.113.7');
    assert.equal(clientIp(req, false), '172.18.0.2');
  });
});

describe('protección CSRF (AF-20)', () => {
  it('las páginas del panel llevan el token en todos sus formularios', async () => {
    app.as(await login('10.0.5.1'));
    for (const p of ['/panel', '/panel/usuarios', '/panel/ajustes', '/panel/cumpleanos', '/panel/cuenta']) {
      const page = await app.text(p);
      const forms = page.match(/<form\b[^>]*method="post"[^>]*>/g) ?? [];
      const tokens = page.match(/name="_csrf" value="[\w-]{43}"/g) ?? [];
      assert.ok(forms.length >= 1, p);
      assert.equal(tokens.length, forms.length, p);
    }
  });

  it('rechaza un POST del panel sin token, con token falso o con el de otra sesión', async () => {
    const cookie = await login('10.0.6.1');
    app.as('');
    const other = await login('10.0.6.2');
    app.as(cookie);
    const data: FormData = { name: 'Intento CSRF' };
    const token = new URLSearchParams(csrfBody(other)).get('_csrf') ?? '';
    for (const forged of [data, { ...data, _csrf: 'A'.repeat(43) }, { ...data, _csrf: token }]) assert.equal((await app.form('/panel/ajustes', forged)).status, 403);
    assert.equal((await app.deps.store.studioById(app.studio.id))?.name, app.studio.name);
    assert.equal((await app.form('/panel/logout')).status, 403);
    assert.equal((await app.post('/panel/logout')).status, 303);
  });

  it('rechaza los POST que vienen de otra web', async () => {
    app.as(await login('10.0.7.1'));
    const data = { name: 'Otra web' };
    assert.equal((await app.post('/panel/ajustes', data, { Origin: 'https://malvada.example' })).status, 403);
    assert.equal((await app.post('/panel/ajustes', data, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await app.deps.store.studioById(app.studio.id))?.name, app.studio.name);
    app.as('');
    const credentials = { email: owner.email, password: TEST_PASSWORD };
    assert.equal((await app.form('/panel/login', credentials, from('10.0.7.2', { Origin: 'https://malvada.example' }))).status, 403);
    assert.equal((await app.send(app.studio.slug, {}, from('10.0.7.3', { Origin: 'https://malvada.example' }))).status, 403);
    assert.equal((await app.form('/panel/login', credentials, from('10.0.7.4', { Origin: app.base }))).status, 303);
  });
});
