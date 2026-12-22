// AF-17 · Cuentas por persona: acceso por correo, permisos de dueño y empleado, altas y bajas.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { createConsent } from '../../src/domain/consents.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
const employee = testUser(studio, 'empleado');
let server: http.Server;
let base = '';
let consentId = '';
let clientId = '';

async function login(email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await fetch(`${base}/panel/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }).toString(),
  });
  return res.status === 303 ? ((res.headers.get('set-cookie') ?? '').split(';')[0] ?? '') : '';
}

function as(cookie: string) {
  return (p: string, body?: Record<string, string>): Promise<Response> => fetch(base + p, {
    redirect: 'manual',
    method: body ? 'POST' : 'GET',
    headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    ...(body ? { body: csrfBody(cookie, new URLSearchParams(body).toString()) } : {}),
  });
}

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  await deps.store.saveUser(employee);
  const r = await createConsent(deps, studio, validBody());
  assert.ok('consent' in r);
  consentId = r.consent.id;
  clientId = r.client.id;
  const config = { ...readConfig({}), publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('cuentas y permisos (AF-17)', () => {
  it('la pantalla de acceso pide correo y no lista los estudios', async () => {
    const page = await (await fetch(`${base}/panel/login`)).text();
    assert.match(page, /name="email"/);
    assert.ok(!page.includes(studio.name) && !page.includes('<select'));
  });

  it('el empleado entra a consentimientos, clientes, anexo y QR', async () => {
    const get = as(await login(employee.email));
    for (const p of ['/panel', '/panel/consentimientos', `/panel/consentimientos/${consentId}`, `/panel/consentimientos/${consentId}/pdf`, '/panel/clientes', `/panel/clientes/${clientId}`, '/panel/qr']) {
      assert.equal((await get(p)).status, 200, p);
    }
    assert.equal((await get(`/panel/consentimientos/${consentId}/anexo`, { needles: 'Aguja 3RL' })).status, 303);
  });

  it('el empleado no entra a ajustes, usuarios, cumpleaños ni correos', async () => {
    const get = as(await login(employee.email));
    for (const p of ['/panel/ajustes', '/panel/usuarios', '/panel/cumpleanos', '/panel/cumpleanos/vista-previa', '/panel/correos']) {
      assert.equal((await get(p)).status, 403, p);
    }
    assert.equal((await get('/panel/ajustes', { name: 'Intento' })).status, 403);
    assert.equal((await get('/panel/usuarios', { name: 'X', email: 'x@x.example', password: 'una-clave-larga' })).status, 403);
    assert.equal((await get(`/panel/clientes/${clientId}/cumpleanos`, {})).status, 403);
    assert.equal((await deps.store.studioById(studio.id))?.name, studio.name);
    const menu = await (await get('/panel')).text();
    assert.ok(!menu.includes('/panel/ajustes') && !menu.includes('/panel/usuarios'));
  });

  it('el dueño da de alta a un empleado con validaciones', async () => {
    const post = as(await login(owner.email));
    const short = await post('/panel/usuarios', { name: 'Nuevo', email: 'nuevo@estudio.example', password: 'corta' });
    assert.match(await short.text(), /al menos 10 caracteres/);
    const dup = await post('/panel/usuarios', { name: 'Nuevo', email: employee.email, password: 'una-clave-larga' });
    assert.match(await dup.text(), /Ya hay una cuenta/);
    assert.equal((await post('/panel/usuarios', { name: 'Nuevo', email: 'nuevo@estudio.example', password: 'una-clave-larga' })).status, 303);
    assert.ok(await login('nuevo@estudio.example', 'una-clave-larga'));
  });

  it('el dueño da de baja a un empleado: pierde la sesión y ya no puede entrar', async () => {
    const employeeCookie = await login(employee.email);
    const post = as(await login(owner.email));
    assert.equal((await post(`/panel/usuarios/${employee.id}/baja`, {})).status, 303);
    assert.equal((await as(employeeCookie)('/panel')).status, 303);
    assert.equal(await login(employee.email), '');
    assert.equal((await post(`/panel/usuarios/${employee.id}/alta`, {})).status, 303);
    assert.ok(await login(employee.email));
    assert.equal((await post(`/panel/usuarios/${owner.id}/baja`, {})).status, 404);
  });

  it('un usuario de otro estudio no ve nada de este', async () => {
    const other = testStudio({ id: 'st_otro', slug: 'otro' });
    await deps.store.saveStudio(other);
    const otherOwner = testUser(other, 'dueño');
    await deps.store.saveUser(otherOwner);
    const get = as(await login(otherOwner.email));
    assert.equal((await get(`/panel/consentimientos/${consentId}`)).status, 404);
    assert.equal((await get(`/panel/consentimientos/${consentId}/pdf`)).status, 404);
    assert.equal((await get(`/panel/clientes/${clientId}`)).status, 404);
    assert.equal((await get(`/panel/usuarios/${employee.id}/baja`, {})).status, 404);
    assert.ok(!(await (await get('/panel/consentimientos')).text()).includes(consentId));
  });
});
