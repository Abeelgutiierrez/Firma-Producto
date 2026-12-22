// AF-22 · Registro de accesos: quién ve, descarga o cambia cada consentimiento, sin datos de salud y sin poder borrarlo.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { createConsent } from '../../src/domain/consents.js';
import { SimulatedMailer, sendBirthday } from '../../src/domain/email.js';
import type { Consent } from '../../src/domain/types.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
const employee = testUser(studio, 'empleado');
let consent: Consent;
let server: http.Server;
let base = '';

async function login(email: string): Promise<string> {
  const res = await fetch(`${base}/panel/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password: TEST_PASSWORD }).toString(),
  });
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}
const get = (cookie: string, p: string): Promise<Response> => fetch(base + p, { headers: { Cookie: cookie }, redirect: 'manual' });
const actions = async (target: string): Promise<string[]> => (await deps.store.accessLogFor(studio.id, target)).map((e) => e.action).reverse();

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  await deps.store.saveUser(employee);
  const r = await createConsent(deps, studio, validBody({ healthNotes: 'Observación de salud ficticia', checks: { read: true, privacy: true, marketing: true, images: false } }));
  assert.ok('consent' in r);
  consent = r.consent;
  const config = { ...readConfig({}), publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('registro de accesos (AF-22)', () => {
  it('registra ver, ver PDF, descargar, verificar y editar el anexo, con persona, IP y hora', async () => {
    const cookie = await login(employee.email);
    const id = consent.id;
    for (const p of [`/panel/consentimientos/${id}`, `/panel/consentimientos/${id}/pdf`, `/panel/consentimientos/${id}/pdf?download=1`, `/panel/consentimientos/${id}?verificar=1`]) {
      assert.equal((await get(cookie, p)).status, 200, p);
    }
    const annex = await fetch(`${base}/panel/consentimientos/${id}/anexo`, {
      method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: csrfBody(cookie, 'needles=Aguja+ficticia'),
    });
    assert.equal(annex.status, 303);
    assert.deepEqual(await actions(id), ['ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'verificar_integridad', 'editar_anexo']);
    const [last] = await deps.store.accessLogFor(studio.id, id);
    assert.equal(last?.userId, employee.id);
    assert.equal(last?.userName, employee.name);
    assert.equal(last?.ip, '127.0.0.1');
    assert.ok(Date.now() - new Date(last?.at ?? 0).getTime() < 60000);
  });

  it('registra la ficha del cliente, el envío de un correo y su apertura', async () => {
    const cookie = await login(owner.email);
    assert.equal((await get(cookie, `/panel/clientes/${consent.clientId}`)).status, 200);
    const client = await deps.store.clientById(studio.id, consent.clientId);
    assert.ok(client);
    const sent = await sendBirthday({ ...deps, mailer: new SimulatedMailer(), baseUrl: 'https://firma.example' }, studio, client, { manual: true, userId: owner.id });
    assert.ok('msg' in sent);
    assert.equal((await get(cookie, `/panel/correos/${sent.msg.id}`)).status, 200);
    assert.deepEqual(await actions(consent.clientId), ['ver_cliente', 'enviar_correo']);
    assert.deepEqual(await actions(sent.msg.id), ['ver_correo']);
  });

  it('registra la descarga del cliente con su enlace, sin persona del estudio', async () => {
    assert.equal((await fetch(`${base}/c/${consent.id}/pdf?t=${consent.publicToken}`)).status, 200);
    const [last] = await deps.store.accessLogFor(studio.id, consent.id);
    assert.equal(last?.action, 'descarga_cliente');
    assert.equal(last?.userId, null);
  });

  it('el dueño ve el historial en el detalle; el empleado no', async () => {
    const ownerPage = await (await get(await login(owner.email), `/panel/consentimientos/${consent.id}`)).text();
    assert.match(ownerPage, /Historial de accesos/);
    assert.match(ownerPage, /Descargó el PDF/);
    assert.match(ownerPage, /El cliente \(enlace\)/);
    assert.ok(ownerPage.includes(employee.name));
    const employeePage = await (await get(await login(employee.email), `/panel/consentimientos/${consent.id}`)).text();
    assert.doesNotMatch(employeePage, /Historial de accesos/);
  });

  it('no guarda datos de salud ni contenido del consentimiento', async () => {
    const rows = await deps.db.query('SELECT * FROM access_log');
    assert.ok(rows.length > 5);
    const dump = JSON.stringify(rows);
    assert.deepEqual(Object.keys(rows[0] ?? {}).sort(), ['action', 'at', 'id', 'ip', 'studio_id', 'target', 'user_id']);
    for (const text of ['Observación de salud ficticia', 'ana@persona.example', 'Aguja ficticia']) assert.ok(!dump.includes(text), text);
  });

  it('solo se añaden entradas: ni editar ni borrar, salvo la purga de conservación (AF-25)', async () => {
    await assert.rejects(deps.db.query("UPDATE access_log SET action = 'ver_pdf'"), /solo admite añadir/);
    await assert.rejects(deps.db.query('DELETE FROM access_log'), /solo admite añadir/);
    await assert.rejects(deps.db.query("INSERT INTO access_log (studio_id, action, target) VALUES ($1, 'borrar_todo', 'x')", [studio.id]), /access_log_action_check/);
    const before = (await deps.db.query('SELECT id FROM access_log')).length;
    const purged = await deps.db.tx(async (q) => {
      await q.query("SELECT set_config('firma.purga_registro', 'on', true)");
      return (await q.query("DELETE FROM access_log WHERE action = 'ver_correo' RETURNING id")).length;
    });
    assert.equal(purged, 1);
    assert.equal((await deps.db.query('SELECT id FROM access_log')).length, before - 1);
    await assert.rejects(deps.db.query('DELETE FROM access_log'), /solo admite añadir/);
  });

  it('el historial de un estudio no incluye accesos de otro', async () => {
    assert.deepEqual(await deps.store.accessLogFor('st_otro', consent.id), []);
  });
});
