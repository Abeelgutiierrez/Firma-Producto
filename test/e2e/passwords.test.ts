// AF-19 · Cambio de contraseña desde «Mi cuenta» y recuperación por correo con enlace de un solo uso.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import { hashResetToken, RESET_MINUTES, RESET_SENT } from '../../src/domain/passwords.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser } from '../helpers.js';

class CapturingMailer implements Mailer {
  readonly live = false;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  async send(msg: OutgoingMail): Promise<{ status: 'simulado' }> {
    this.sent.push(msg);
    return { status: 'simulado' };
  }
}

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
const employee = testUser(studio, 'empleado');
const mailer = new CapturingMailer();
const pending: Array<Promise<unknown>> = [];
let server: http.Server;
let base = '';

const form = (body: Record<string, string>): string => new URLSearchParams(body).toString();
const req = (p: string, init: RequestInit = {}): Promise<Response> => fetch(base + p, { redirect: 'manual', ...init });
const post = (p: string, body: string, cookie = ''): Promise<Response> =>
  req(p, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) }, body });
async function login(email: string, password: string): Promise<{ status: number; cookie: string }> {
  const res = await post('/panel/login', form({ email, password }));
  return { status: res.status, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '' };
}
async function askReset(email: string, ip = '127.0.0.1'): Promise<Response> {
  const res = await req('/panel/recuperar', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': ip }, body: form({ email }) });
  await Promise.all(pending.splice(0));
  return res;
}
const resetLink = (msg: OutgoingMail | undefined): string => {
  const m = /href="https?:\/\/[^"]+(\/panel\/restablecer\/[\w-]+)"/.exec(msg?.html ?? '');
  assert.ok(m?.[1], 'el correo lleva el enlace');
  return m[1];
};

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  await deps.store.saveUser(employee);
  const config = { ...readConfig({}), publicUrl: 'https://firma.example', publicDir: path.resolve('public'), trustProxy: true };
  const handler = createApp({
    config, ...deps, mailer, sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db),
    log: () => {}, background: (task) => { pending.push(task); },
  });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('cambio de contraseña (AF-19)', () => {
  it('una empleada la cambia desde «Mi cuenta» pidiendo la actual, y se cierran sus otras sesiones', async () => {
    const other = await login(employee.email, TEST_PASSWORD);
    const here = await login(employee.email, TEST_PASSWORD);
    assert.equal((await req('/panel/cuenta', { headers: { Cookie: here.cookie } })).status, 200);
    const wrong = await post('/panel/cuenta/contrasena', csrfBody(here.cookie, form({ current: 'no-es-esta-clave', password: 'nueva-clave-ficticia', repeat: 'nueva-clave-ficticia' })), here.cookie);
    assert.equal(wrong.status, 200);
    assert.match(await wrong.text(), /actual no es correcta/);
    const mismatch = await post('/panel/cuenta/contrasena', csrfBody(here.cookie, form({ current: TEST_PASSWORD, password: 'nueva-clave-ficticia', repeat: 'otra-cosa-distinta' })), here.cookie);
    assert.match(await mismatch.text(), /no coinciden/);
    const ok = await post('/panel/cuenta/contrasena', csrfBody(here.cookie, form({ current: TEST_PASSWORD, password: 'nueva-clave-ficticia', repeat: 'nueva-clave-ficticia' })), here.cookie);
    assert.equal(ok.status, 303);
    const fresh = (ok.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    assert.ok(fresh && fresh !== here.cookie);
    // Las sesiones anteriores (incluida la de este dispositivo) se cierran; la nueva sirve.
    assert.equal((await req('/panel', { headers: { Cookie: other.cookie } })).status, 303);
    assert.equal((await req('/panel', { headers: { Cookie: here.cookie } })).status, 303);
    assert.equal((await req('/panel/cuenta', { headers: { Cookie: fresh } })).status, 200);
    assert.equal((await login(employee.email, TEST_PASSWORD)).status, 401);
    assert.equal((await login(employee.email, 'nueva-clave-ficticia')).status, 303);
    assert.ok((await deps.store.accessLogFor(studio.id, employee.id)).some((e) => e.action === 'cambiar_contrasena'));
  });

  it('sin token CSRF no se cambia', async () => {
    const { cookie } = await login(owner.email, TEST_PASSWORD);
    const res = await post('/panel/cuenta/contrasena', form({ current: TEST_PASSWORD, password: 'otra-clave-ficticia', repeat: 'otra-clave-ficticia' }), cookie);
    assert.equal(res.status, 403);
  });
});

describe('recuperación por correo (AF-19)', () => {
  it('responde lo mismo exista o no la cuenta, y solo envía si existe', async () => {
    const before = mailer.sent.length;
    const unknown = await askReset('nadie@inexistente.example', '198.51.100.1');
    const known = await askReset(owner.email, '198.51.100.1');
    assert.equal(unknown.status, 200);
    assert.equal(known.status, 200);
    const [a, b] = [await unknown.text(), await known.text()];
    assert.ok(a.includes(RESET_SENT.slice(0, 40)) && b.includes(RESET_SENT.slice(0, 40)));
    assert.equal(a, b);
    assert.equal(mailer.sent.length, before + 1);
    assert.equal(mailer.sent.at(-1)?.to, owner.email);
  });

  it('el enlace sirve una sola vez, cierra las sesiones y deja entrar con la nueva', async () => {
    const session = await login(owner.email, TEST_PASSWORD);
    await askReset(owner.email, '198.51.100.2');
    const link = resetLink(mailer.sent.at(-1));
    const token = link.split('/').pop() ?? '';
    // Solo el hash en la base; el correo guardado no lleva el enlace.
    const rows = await deps.db.query<{ token_hash: string }>('SELECT token_hash FROM password_resets');
    assert.ok(rows.some((r) => r.token_hash === hashResetToken(token)) && rows.every((r) => r.token_hash !== token));
    const stored = (await deps.store.mailsOf(studio.id)).find((m) => m.kind === 'recuperacion');
    assert.ok(stored && !stored.html.includes(token) && stored.clientId === null);
    assert.equal((await req(link)).status, 200);
    const short = await post(link, form({ password: 'corta', repeat: 'corta' }));
    assert.equal(short.status, 422);
    const done = await post(link, form({ password: 'recuperada-ficticia', repeat: 'recuperada-ficticia' }));
    assert.equal(done.status, 303);
    assert.equal(done.headers.get('location'), '/panel/login?msg=restablecida');
    assert.equal((await req('/panel', { headers: { Cookie: session.cookie } })).status, 303);
    assert.equal((await login(owner.email, 'recuperada-ficticia')).status, 303);
    // Segundo uso: no vale.
    assert.equal((await req(link)).status, 410);
    assert.equal((await post(link, form({ password: 'otra-mas-ficticia', repeat: 'otra-mas-ficticia' }))).status, 410);
    assert.ok((await deps.store.accessLogFor(studio.id, owner.id)).some((e) => e.action === 'restablecer_contrasena'));
  });

  it('caduca a la hora, y un token inventado no sirve', async () => {
    await askReset(employee.email, '198.51.100.3');
    const link = resetLink(mailer.sent.at(-1));
    const hash = hashResetToken(link.split('/').pop() ?? '');
    await deps.db.query('UPDATE password_resets SET expires_at = $2 WHERE token_hash = $1', [hash, new Date(Date.now() - 1000).toISOString()]);
    assert.equal((await req(link)).status, 410);
    assert.equal((await req(`/panel/restablecer/${'B'.repeat(43)}`)).status, 410);
    assert.equal(RESET_MINUTES, 60);
  });

  it('limita las solicitudes por correo (sin delatarlo) y por IP', async () => {
    const before = mailer.sent.length;
    for (let i = 0; i < 5; i++) assert.equal((await askReset(employee.email, `203.0.113.${i + 10}`)).status, 200);
    // Ya se envió uno en la prueba anterior: solo salen 2 más (3 por hora), el resto se ignora en silencio.
    assert.equal(mailer.sent.length, before + 2);
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) last = await askReset(`otro${i}@inexistente.example`, '192.0.2.99');
    assert.equal(last?.status, 429);
  });

  it('una cuenta dada de baja no recibe enlace', async () => {
    const off = { ...testUser(studio, 'empleado', 'baja@estudio.example'), active: false };
    await deps.store.saveUser(off);
    const before = mailer.sent.length;
    await askReset(off.email, '198.51.100.4');
    assert.equal(mailer.sent.length, before);
  });
});
