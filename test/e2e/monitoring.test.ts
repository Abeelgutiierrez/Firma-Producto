// AF-31 · Recorre los flujos con datos ficticios y comprueba que ni el registro ni los avisos llevan datos
// personales o de salud; que los errores 500 y los fallos de correo avisan; y que /health vigila la base.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import type { MailStatus } from '../../src/domain/types.js';
import { unsubscribeToken } from '../../src/domain/unsubscribe.js';
import type { Alerter } from '../../src/ops/alerts.js';
import type { LogEntry } from '../../src/ops/log.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import type { Store } from '../../src/storage/store.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

/** Proveedor que rechaza todo: así se prueban los avisos de fallo de envío. */
class FailingMailer implements Mailer {
  readonly live = true;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  async send(msg: OutgoingMail): Promise<{ status: MailStatus; error?: string }> {
    this.sent.push(msg);
    return { status: 'error', error: `550 buzón ${msg.to} no existe` };
  }
}

const PERSON = {
  firstName: 'Eulalia', lastName: 'Zaragüeta Ficticia', dni: '48151623R', email: 'eulalia.zaragueta@persona.example',
  phone: '611223344', address: 'Calle Inventada 42', healthNotes: 'Hemofilia ficticia de prueba',
};

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio);
const mailer = new FailingMailer();
const logs: LogEntry[] = [];
const alerts: Array<{ key: string; title: string; detail: string }> = [];
const alerter: Alerter = { alert: async (key, title, detail) => { alerts.push({ key, title, detail }); } };
const pending: Array<Promise<unknown>> = [];
const faults = { consentById: false, ping: false };
// Misma base, pero con fallos que se encienden a voluntad. El error simula un fallo de Postgres con datos dentro.
const store = Object.create(deps.store) as Store;
store.consentById = async (id) => {
  if (faults.consentById) throw new Error(`violación de restricción: (email)=(${PERSON.email}) dni=${PERSON.dni}`);
  return deps.store.consentById(id);
};
store.ping = async () => { if (faults.ping) throw new Error('connect ECONNREFUSED 10.0.0.5:5432'); };
let server: http.Server;
let base = '';

const req = (p: string, init: RequestInit = {}): Promise<Response> => fetch(base + p, { redirect: 'manual', ...init });
const form = (body: string, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, ...headers }, body,
});

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const config = { ...readConfig({}), publicUrl: 'https://firma.example', publicDir: path.resolve('public') };
  const handler = createApp({
    config, ...deps, store, mailer, sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db),
    log: (e) => { logs.push(e); }, alerts: alerter, background: (t) => { pending.push(t); },
  });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('monitorización (AF-31)', () => {
  let consentId = '';

  it('recorre los flujos habituales con datos ficticios', async () => {
    const signed = await req(`/api/s/${studio.slug}/consents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody({ ...PERSON, checks: { read: true, privacy: true, marketing: true, images: false } })),
    });
    assert.equal(signed.status, 201);
    await Promise.all(pending.splice(0));
    consentId = /gracias\/(\w+)/.exec(((await signed.json()) as { redirect: string }).redirect)?.[1] ?? '';

    const loginRes = await req('/panel/login', form(new URLSearchParams({ email: owner.email, password: TEST_PASSWORD }).toString()));
    const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const client = (await deps.store.clientsOf(studio.id))[0];
    assert.ok(client);
    for (const p of ['/panel', `/panel/consentimientos/${consentId}`, `/panel/clientes/${client.id}`, '/panel/correos']) {
      assert.equal((await req(p, { headers: { Cookie: cookie } })).status, 200, p);
    }
    await req(`/panel/clientes/${client.id}/cumpleanos`, form(csrfBody(cookie), { Cookie: cookie }));
    await req('/panel/recuperar', form(new URLSearchParams({ email: owner.email }).toString()));
    await Promise.all(pending.splice(0));
    await req(`/baja/${unsubscribeToken(deps.keys, client)}`, form('List-Unsubscribe=One-Click'));
  });

  it('un fallo de envío de correo avisa al equipo', () => {
    const keys = alerts.map((a) => a.key);
    assert.ok(keys.includes('correo:copia'), keys.join());
    assert.ok(keys.includes('correo:cumpleaños'));
    assert.ok(keys.includes('correo:recuperacion'));
  });

  it('un error del servidor da 500 sin detalles, queda registrado con contexto y avisa', async () => {
    faults.consentById = true;
    const res = await req(`/s/${studio.slug}/gracias/${consentId}?t=secreto-de-prueba`);
    faults.consentById = false;
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes('violación'));
    const entry = logs.find((l) => l.event === 'error_peticion');
    assert.equal(entry?.status, 500);
    assert.equal(entry?.path, `/s/${studio.slug}/gracias/${consentId}`);
    assert.ok(alerts.some((a) => a.key === 'peticion:500'));
  });

  it('/health responde 503 si la base no contesta', async () => {
    assert.equal((await req('/health')).status, 200);
    faults.ping = true;
    const res = await req('/health');
    faults.ping = false;
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { ok: false, error: 'base de datos' });
  });

  it('ni el registro ni los avisos contienen datos personales, de salud ni secretos', () => {
    assert.ok(logs.length >= 3, 'hay registro que revisar');
    const all = JSON.stringify(logs) + JSON.stringify(alerts);
    for (const [field, value] of Object.entries(PERSON)) assert.ok(!all.includes(value), `${field} en el registro`);
    assert.ok(!all.includes('secreto-de-prueba'), 'token de la URL');
    assert.ok(!all.includes(TEST_PASSWORD), 'contraseña');
    assert.ok(!all.includes(owner.email), 'correo del dueño');
    assert.ok(!/[A-Za-z0-9_-]{43}/.test(all), 'tokens de enlaces');
  });
});
