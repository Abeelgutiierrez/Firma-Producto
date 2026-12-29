// AF-18 · Sesiones persistentes: en la base, con hash, caducidad, limpieza y cookie segura en producción.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
const servers: http.Server[] = [];

/** Arranca una instancia nueva de la app sobre la misma base (como un reinicio o un despliegue). */
async function startApp(): Promise<string> {
  const config = { ...readConfig({}), publicDir: path.resolve('public'), brandDir: deps.brandDir };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  const server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const sidOf = (setCookie: string): string => /sid=([^;]+)/.exec(setCookie)?.[1] ?? '';

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
});

after(async () => {
  for (const s of servers) await new Promise<void>((resolve) => s.close(() => resolve()));
});

describe('sesiones en la base de datos (AF-18)', () => {
  it('guarda solo el hash del identificador', async () => {
    const sessions = new DbSessions(deps.db, { secure: false });
    const sid = sidOf(await sessions.start({ studioId: studio.id, userId: owner.id }));
    assert.ok(sid.length >= 40);
    const rows = await deps.db.query<{ id_hash: string }>('SELECT id_hash FROM sessions');
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => r.id_hash !== sid && /^[0-9a-f]{64}$/.test(r.id_hash)));
    assert.deepEqual(await sessions.userFor(sid), { studioId: studio.id, userId: owner.id });
  });

  it('la sesión sobrevive a un reinicio de la app', async () => {
    const first = await startApp();
    const login = await fetch(`${first}/panel/login`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email: owner.email, password: TEST_PASSWORD }).toString(),
    });
    assert.equal(login.status, 303);
    const cookie = `sid=${sidOf(login.headers.get('set-cookie') ?? '')}`;
    const second = await startApp();
    assert.equal((await fetch(`${second}/panel`, { headers: { Cookie: cookie }, redirect: 'manual' })).status, 200);
    const out = await fetch(`${second}/panel/logout`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: csrfBody(cookie), redirect: 'manual' });
    assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
    assert.equal((await fetch(`${first}/panel`, { headers: { Cookie: cookie }, redirect: 'manual' })).status, 303);
  });

  it('caduca a las 12 horas y la limpieza borra las caducadas', async () => {
    let now = new Date('2026-12-22T10:00:00Z');
    const sessions = new DbSessions(deps.db, { secure: false, now: () => now });
    const sid = sidOf(await sessions.start({ studioId: studio.id, userId: owner.id }));
    now = new Date('2026-12-22T21:59:00Z');
    assert.ok(await sessions.userFor(sid));
    now = new Date('2026-12-22T22:00:01Z');
    assert.equal(await sessions.userFor(sid), null);
    assert.ok((await sessions.purgeExpired()) >= 1);
    assert.equal((await deps.db.query('SELECT 1 FROM sessions WHERE expires_at <= $1', [now.toISOString()])).length, 0);
  });

  it('la cookie lleva Secure en producción, y HttpOnly y SameSite siempre', async () => {
    const prod = await new DbSessions(deps.db, { secure: true }).start({ studioId: studio.id, userId: owner.id });
    assert.match(prod, /HttpOnly/);
    assert.match(prod, /SameSite=Lax/);
    assert.match(prod, /; Secure/);
    const dev = await new DbSessions(deps.db, { secure: false }).start({ studioId: studio.id, userId: owner.id });
    assert.doesNotMatch(dev, /Secure/);
  });

  it('rechaza identificadores con formato extraño o inventados', async () => {
    const sessions = new DbSessions(deps.db, { secure: false });
    for (const sid of ['', 'x', "' OR 1=1 --", 'a'.repeat(43)]) assert.equal(await sessions.userFor(sid), null, sid);
  });

  it('cerrar todas las sesiones de una persona (baja)', async () => {
    const sessions = new DbSessions(deps.db, { secure: false });
    const a = sidOf(await sessions.start({ studioId: studio.id, userId: owner.id }));
    const b = sidOf(await sessions.start({ studioId: studio.id, userId: owner.id }));
    await sessions.endAllFor(owner.id);
    assert.equal(await sessions.userFor(a), null);
    assert.equal(await sessions.userFor(b), null);
  });
});
