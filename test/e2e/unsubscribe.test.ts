// AF-14 · Baja de las promociones con un clic: enlace firmado sin datos personales, cabeceras List-Unsubscribe
// y ningún correo comercial más tras la baja, ni automático ni manual. Solo datos ficticios.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { birthIn } from '../../scripts/seed.js';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { KeyRing } from '../../src/crypto/keys.js';
import { createConsent } from '../../src/domain/consents.js';
import { runBirthdayJob, sendBirthday } from '../../src/domain/email.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import { unsubscribeToken, verifyUnsubscribeToken } from '../../src/domain/unsubscribe.js';
import type { Client } from '../../src/domain/types.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_KEYS, TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

class CapturingMailer implements Mailer {
  readonly live = false;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  async send(msg: OutgoingMail): Promise<{ status: 'simulado' }> {
    this.sent.push(msg);
    return { status: 'simulado' };
  }
}

const BASE_URL = 'https://firma.example';
const deps = await testDeps();
const studio = testStudio();
const employee = testUser(studio, 'empleado');
const owner = testUser(studio, 'dueño');
const mailer = new CapturingMailer();
const commercial = { store: deps.store, mailer, keys: deps.keys, baseUrl: BASE_URL };
let server: http.Server;
let base = '';

const req = (p: string, init: RequestInit = {}): Promise<Response> => fetch(base + p, { redirect: 'manual', ...init });
const form = (body: string, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body,
});

/** Cliente ficticio que acepta promociones y cumple años hoy. */
async function newClient(n: number): Promise<Client> {
  const r = await createConsent(deps, studio, validBody({
    dni: `0000000${n}`.slice(-8) + 'TRWAGMYFPDXBNJZSQVHLCKE'[Number(`0000000${n}`.slice(-8)) % 23],
    firstName: `Cliente${n}`, email: `cliente${n}@persona.example`, birthDate: birthIn(0, 30),
    checks: { read: true, privacy: true, marketing: true, images: false },
  }));
  assert.ok('client' in r, JSON.stringify('errors' in r ? r.errors : {}));
  return r.client;
}
const fresh = async (c: Client): Promise<Client> => (await deps.store.clientById(studio.id, c.id)) as Client;
const linkOf = (msg: OutgoingMail | undefined): string => {
  const m = /href="(https:\/\/firma\.example\/baja\/[\w.-]+)"/.exec(msg?.html ?? '');
  assert.ok(m?.[1], 'el correo lleva el enlace de baja');
  return m[1];
};
async function login(user = employee): Promise<string> {
  const res = await req('/panel/login', form(new URLSearchParams({ email: user.email, password: TEST_PASSWORD }).toString()));
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}
const accessActions = async (target: string): Promise<string[]> =>
  (await deps.db.query<{ action: string }>('SELECT action FROM access_log WHERE target = $1 ORDER BY id', [target])).map((r) => r.action);

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(employee);
  await deps.store.saveUser(owner);
  const config = { ...readConfig({}), publicUrl: BASE_URL, publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer, sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('enlace de baja de las promociones (AF-14)', () => {
  it('el token va firmado, no lleva datos personales y sobrevive a una rotación de claves', async () => {
    const client = await newClient(1);
    const token = unsubscribeToken(TEST_KEYS, client);
    assert.deepEqual(verifyUnsubscribeToken(TEST_KEYS, token), { studioId: studio.id, clientId: client.id });
    for (const personal of [client.email, client.firstName, client.dni, client.lastName]) assert.ok(!token.includes(personal));
    const forged = token.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'));
    assert.equal(verifyUnsubscribeToken(TEST_KEYS, forged), null);
    assert.equal(verifyUnsubscribeToken(TEST_KEYS, token.replace(client.id, 'cl_000000000000')), null);
    assert.equal(verifyUnsubscribeToken(KeyRing.parse(KeyRing.generate('test')), token), null, 'otra clave con el mismo id no vale');
    const rotated = KeyRing.parse(`${KeyRing.generate('nueva')},test:${TEST_KEYS.current.key.toString('base64')}`);
    assert.ok(verifyUnsubscribeToken(rotated, token), 'los enlaces viejos siguen valiendo con la clave antigua en DATA_KEYS');
  });

  it('la felicitación lleva el enlace y las cabeceras List-Unsubscribe; el transaccional no', async () => {
    const client = await newClient(2);
    mailer.sent.length = 0;
    const r = await sendBirthday(commercial, studio, client, { manual: true });
    assert.ok('msg' in r);
    const msg = mailer.sent[0];
    const url = linkOf(msg);
    assert.equal(msg?.headers?.['List-Unsubscribe'], `<${url}>`);
    assert.equal(msg?.headers?.['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.ok(!msg?.html.includes('palabra BAJA'));
  });

  it('abrir el enlace no da de baja; el botón sí, con fecha, origen y registro', async () => {
    const client = await newClient(3);
    const p = new URL(`${BASE_URL}/baja/${unsubscribeToken(TEST_KEYS, client)}`).pathname;
    const page = await req(p);
    assert.equal(page.status, 200);
    const text = await page.text();
    assert.ok(text.includes(studio.name) && text.includes('Darme de baja'));
    assert.ok(text.includes(`--accent:${studio.color}`) || text.includes(studio.color), 'con la marca del estudio');
    assert.equal((await fresh(client)).marketing, true, 'un antivirus que abra el enlace no da de baja');

    const done = await req(p, form('', { Origin: base }));
    assert.equal(done.status, 200);
    assert.ok((await done.text()).includes('Te has dado de baja'));
    const after = await fresh(client);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'enlace');
    assert.ok(after.marketingAt && Date.now() - Date.parse(after.marketingAt) < 60000);
    assert.deepEqual(await accessActions(client.id), ['baja_comercial']);

    // Repetir no cambia la fecha ni duplica el registro.
    await req(p, form('', { Origin: base }));
    assert.equal((await fresh(client)).marketingAt, after.marketingAt);
    assert.deepEqual(await accessActions(client.id), ['baja_comercial']);
    assert.ok((await (await req(p)).text()).includes('Te has dado de baja'));
  });

  it('el botón de baja del programa de correo (POST de un clic desde fuera) funciona sin CSRF', async () => {
    const client = await newClient(4);
    const p = `/baja/${unsubscribeToken(TEST_KEYS, client)}`;
    const res = await req(p, form('List-Unsubscribe=One-Click', { Origin: 'https://mail.proveedor.example', 'Sec-Fetch-Site': 'cross-site' }));
    assert.equal(res.status, 200);
    const after = await fresh(client);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'cabecera');
  });

  it('un token falso o manipulado no da de baja a nadie', async () => {
    const client = await newClient(5);
    const token = unsubscribeToken(TEST_KEYS, client);
    for (const bad of [`${token}x`, token.slice(0, -2) + 'zz', 'test.st_x.cl_x.' + 'A'.repeat(43), 'basura']) {
      const res = await req(`/baja/${bad}`, form('List-Unsubscribe=One-Click'));
      assert.equal(res.status, 404, bad);
    }
    assert.equal((await fresh(client)).marketing, true);
  });

  it('tras la baja no sale ningún correo comercial más, ni automático ni manual', async () => {
    const client = await newClient(6);
    await req(`/baja/${unsubscribeToken(TEST_KEYS, client)}`, form('List-Unsubscribe=One-Click'));
    mailer.sent.length = 0;
    await runBirthdayJob(commercial);
    assert.ok(!mailer.sent.some((m) => m.to === client.email), 'la revisión automática no le escribe');

    const cookie = await login(owner);
    const res = await req(`/panel/clientes/${client.id}/cumpleanos`, form(csrfBody(cookie), { Cookie: cookie, Origin: base }));
    assert.equal(res.status, 200);
    assert.ok((await res.text()).includes('no ha aceptado recibir comunicaciones comerciales'));
    assert.ok(!mailer.sent.some((m) => m.to === client.email), 'el envío manual tampoco');
    assert.equal((await deps.store.mailsOf(studio.id)).filter((m) => m.clientId === client.id).length, 0);
  });

  it('la ficha muestra la baja y cuándo; el panel puede registrar una baja pedida por correo', async () => {
    const viaLink = await newClient(7);
    await req(`/baja/${unsubscribeToken(TEST_KEYS, viaLink)}`, form('', { Origin: base }));
    const cookie = await login();
    const ficha = await (await req(`/panel/clientes/${viaLink.id}`, { headers: { Cookie: cookie } })).text();
    assert.ok(ficha.includes('Se dio de baja') && ficha.includes('con el enlace de baja del correo'));

    const viaPanel = await newClient(8);
    const before = await (await req(`/panel/clientes/${viaPanel.id}`, { headers: { Cookie: cookie } })).text();
    assert.ok(before.includes('Dar de baja de las promociones'));
    const res = await req(`/panel/clientes/${viaPanel.id}/baja-promociones`, form(csrfBody(cookie), { Cookie: cookie, Origin: base }));
    assert.equal(res.status, 303);
    const after = await fresh(viaPanel);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'panel');
    const rows = await deps.db.query<{ user_id: string | null }>("SELECT user_id FROM access_log WHERE target = $1 AND action = 'baja_comercial'", [viaPanel.id]);
    assert.deepEqual(rows.map((r) => r.user_id), [employee.id]);
  });
});
