// AF-20 · Límite de intentos (en la base) y protección CSRF del panel.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import { clientIp } from '../../src/http/http.js';
import { RateLimiter, RULES } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
let now = new Date('2026-12-22T10:00:00Z');
const limiter = new RateLimiter(deps.db, () => now);
let server: http.Server;
let base = '';

const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

/** Cada prueba usa su propia IP (la app confía en el proxy: TRUST_PROXY=true). */
function post(p: string, body: string, ip: string, extra: Record<string, string> = {}): Promise<Response> {
  return fetch(base + p, { method: 'POST', redirect: 'manual', headers: { ...FORM, 'X-Forwarded-For': ip, ...extra }, body });
}
const loginBody = (email: string, password: string): string => new URLSearchParams({ email, password }).toString();

async function login(ip: string): Promise<string> {
  const res = await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), ip);
  assert.equal(res.status, 303);
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const config = { ...readConfig({ TRUST_PROXY: 'true' }), publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter, log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('límite de intentos (AF-20)', () => {
  it('bloquea una cuenta tras 5 fallos, aunque luego acierte, y se libera al pasar la ventana', async () => {
    for (let i = 0; i < RULES.loginEmail.limit; i++) {
      assert.equal((await post('/panel/login', loginBody(owner.email, 'contraseña-mala'), `10.0.1.${i}`)).status, 401);
    }
    const blocked = await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), '10.0.1.99');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.match(await blocked.text(), /Demasiados intentos/);
    // Otra cuenta desde la misma IP no se ve afectada.
    assert.equal((await post('/panel/login', loginBody('otra@estudio.example', 'x'), '10.0.1.99')).status, 401);
    now = new Date(now.getTime() + RULES.loginEmail.windowSec * 1000 + 1000);
    assert.equal((await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), '10.0.1.99')).status, 303);
  });

  it('un acceso correcto pone a cero los fallos de la cuenta', async () => {
    for (let i = 0; i < RULES.loginEmail.limit - 1; i++) await post('/panel/login', loginBody(owner.email, 'mala'), '10.0.2.1');
    await login('10.0.2.1');
    for (let i = 0; i < RULES.loginEmail.limit - 1; i++) await post('/panel/login', loginBody(owner.email, 'mala'), '10.0.2.2');
    assert.equal((await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), '10.0.2.2')).status, 303);
  });

  it('limita los intentos de acceso por IP', async () => {
    for (let i = 0; i < RULES.loginIp.limit; i++) {
      assert.notEqual((await post('/panel/login', loginBody(`u${i}@x.example`, 'x'), '10.0.3.1')).status, 429);
    }
    assert.equal((await post('/panel/login', loginBody('otro@x.example', 'x'), '10.0.3.1')).status, 429);
    assert.equal((await post('/panel/login', loginBody('otro@x.example', 'x'), '10.0.3.2')).status, 401);
  });

  it('limita los envíos del formulario público por IP', async () => {
    const api = `/api/s/${studio.slug}/consents`;
    for (let i = 0; i < RULES.consentIp.limit; i++) assert.equal((await post(api, '', '10.0.4.1')).status, 422);
    const res = await post(api, '', '10.0.4.1');
    assert.equal(res.status, 429);
    assert.match(String((await res.json() as { error: string }).error), /Demasiados intentos/);
  });

  it('la IP sale de la última entrada de X-Forwarded-For solo detrás del proxy', () => {
    const req = { headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }, socket: { remoteAddress: '::ffff:172.18.0.2' } } as unknown as http.IncomingMessage;
    assert.equal(clientIp(req, true), '203.0.113.7');
    assert.equal(clientIp(req, false), '172.18.0.2');
  });
});

describe('protección CSRF (AF-20)', () => {
  it('las páginas del panel llevan el token en todos sus formularios', async () => {
    const cookie = await login('10.0.5.1');
    const page = await (await fetch(`${base}/panel/usuarios`, { headers: { Cookie: cookie } })).text();
    const forms = page.match(/<form\b[^>]*method="post"[^>]*>/g) ?? [];
    const tokens = page.match(/name="_csrf" value="[\w-]{43}"/g) ?? [];
    assert.ok(forms.length >= 2);
    assert.equal(tokens.length, forms.length);
  });

  it('rechaza un POST del panel sin token, con token falso o con el de otra sesión', async () => {
    const cookie = await login('10.0.6.1');
    const other = await login('10.0.6.2');
    const body = new URLSearchParams({ name: 'Intento CSRF' }).toString();
    const send = (b: string): Promise<Response> => post('/panel/ajustes', b, '10.0.6.1', { Cookie: cookie });
    assert.equal((await send(body)).status, 403);
    assert.equal((await send(`${body}&_csrf=${'A'.repeat(43)}`)).status, 403);
    assert.equal((await send(csrfBody(other, body))).status, 403);
    assert.equal((await deps.store.studioById(studio.id))?.name, studio.name);
    assert.equal((await post('/panel/logout', '', '10.0.6.1', { Cookie: cookie })).status, 403);
    assert.equal((await post('/panel/logout', csrfBody(cookie), '10.0.6.1', { Cookie: cookie })).status, 303);
  });

  it('rechaza los POST que vienen de otra web', async () => {
    const cookie = await login('10.0.7.1');
    const ok = csrfBody(cookie, new URLSearchParams({ name: 'Otra web' }).toString());
    assert.equal((await post('/panel/ajustes', ok, '10.0.7.1', { Cookie: cookie, Origin: 'https://malvada.example' })).status, 403);
    assert.equal((await post('/panel/ajustes', ok, '10.0.7.1', { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), '10.0.7.2', { Origin: 'https://malvada.example' })).status, 403);
    assert.equal((await post(`/api/s/${studio.slug}/consents`, '', '10.0.7.3', { Origin: 'https://malvada.example' })).status, 403);
    assert.equal((await post('/panel/login', loginBody(owner.email, TEST_PASSWORD), '10.0.7.4', { Origin: base })).status, 303);
  });
});
