// AF-31 · Recorre los flujos con datos ficticios y comprueba que ni el registro ni los avisos llevan datos
// personales o de salud; que los errores 500 y los fallos de correo avisan; y que /health vigila la base.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { unsubscribeToken } from '../../src/domain/unsubscribe.js';
import type { LogEntry } from '../../src/ops/log.js';
import type { Store } from '../../src/storage/store.js';
import { accept, current, fakeDni, reviewBody, sessionBody, TEST_PASSWORD, testDeps, TestMailer, validBody, yesTo } from '../helpers.js';
import { startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

const PERSON = {
  firstName: 'Eulalia', lastName: 'Zaragüeta Ficticia', document: fakeDni(48151623), email: 'eulalia.zaragueta@persona.example', phone: '611223344', zone: 'Omóplato inventado',
};
const HEALTH = 'Hemofilia ficticia de prueba';

const logs: LogEntry[] = [];
const alerts: Array<{ key: string; title: string; detail: string }> = [];
const faults = { consentById: false, ping: false };
let app: TestApp;

before(async () => {
  // Misma base, pero con fallos que se encienden a voluntad. El error simula un fallo de Postgres con datos dentro.
  const deps = await testDeps();
  const store = Object.create(deps.store) as Store;
  store.consentById = async (id) => {
    if (faults.consentById) throw new Error(`violación de restricción: (email)=(${PERSON.email}) dni=${PERSON.document} tel=${PERSON.phone}`);
    return deps.store.consentById(id);
  };
  store.ping = async () => { if (faults.ping) throw new Error('connect ECONNREFUSED 10.0.0.5:5432'); };
  app = await startApp({
    store: store as never, mailer: new TestMailer(Infinity, `550 buzón ${PERSON.email} no existe`),
    log: (e) => { logs.push(e); }, alerts: { alert: async (key, title, detail) => { alerts.push({ key, title, detail }); } },
  });
});
after(() => app.close());

describe('monitorización (AF-31)', () => {
  let id = '';
  let thanks = '';

  it('recorre los flujos habituales con datos ficticios', async () => {
    ({ id, thanks } = await app.sign(validBody({ ...PERSON, ...yesTo({ diabetes: HEALTH }), ...accept({ marketing: true }) })));
    await app.text(thanks);
    await app.login('dueño');
    const at = `/panel/consentimientos/${id}`;
    const consent = await current(app.deps, { id } as never);
    assert.equal((await app.post(`${at}/comprobar`, await reviewBody(app.deps, consent))).status, 303);
    await app.idle();
    const session = Object.fromEntries(Object.entries(sessionBody()).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)]))) as FormData;
    assert.equal((await app.post(`${at}/sesion`, session)).status, 303);
    await app.idle();
    const client = `/panel/clientes/${consent.clientId}`;
    for (const p of ['/panel', at, `${at}?verificar=1`, client, '/panel/correos', '/panel/registro', `/panel/consentimientos?q=${encodeURIComponent(PERSON.email)}`]) await app.text(p);
    assert.equal((await app.post(`${client}/cumpleanos`)).status, 303);
    await app.form('/panel/recuperar', { email: (await app.user('dueño')).email });
    await app.idle();
    await app.form(`/baja/${unsubscribeToken(app.deps.keys, { id: consent.clientId, studioId: app.studio.id })}`, { 'List-Unsubscribe': 'One-Click' });
  });

  it('un fallo de envío de correo avisa al equipo y queda en el registro', () => {
    const keys = alerts.map((a) => a.key);
    for (const key of ['correo:copia', 'correo:justificante', 'correo:cumpleaños', 'correo:recuperacion']) assert.ok(keys.includes(key), `${key}: ${keys.join()}`);
    assert.equal(logs.filter((l) => l.event === 'documentos_no_enviados').length, 2);
  });

  it('un error del servidor da 500 sin detalles, queda registrado con contexto y avisa', async () => {
    faults.consentById = true;
    const res = await app.req(`/panel/consentimientos/${id}?secreto=de-prueba`);
    const link = await app.req(thanks);
    faults.consentById = false;
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes('violación'));
    assert.equal(link.status, 500);
    const [entry, second] = logs.filter((l) => l.event === 'error_peticion');
    assert.equal(entry?.status, 500);
    assert.equal(entry?.path, `/panel/consentimientos/${id}`);
    // El token de un enlace personal no se guarda nunca.
    assert.equal(second?.path, `/s/${app.studio.slug}/gracias/:token`);
    assert.ok(alerts.some((a) => a.key === 'peticion:500'));
  });

  it('/health responde 503 si la base no contesta', async () => {
    assert.equal((await app.req('/health')).status, 200);
    faults.ping = true;
    const res = await app.req('/health');
    faults.ping = false;
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { ok: false, error: 'base de datos' });
  });

  it('ni el registro ni los avisos contienen datos personales, de salud ni secretos', () => {
    assert.ok(logs.length >= 5, 'hay registro que revisar');
    const all = JSON.stringify(logs) + JSON.stringify(alerts);
    for (const [field, value] of Object.entries({ ...PERSON, HEALTH })) assert.ok(!all.includes(value), `${field} en el registro`);
    for (const word of ['Hemofilia', 'Zarag', 'de-prueba"', TEST_PASSWORD, `dueno@${app.studio.slug}.example`]) assert.ok(!all.includes(word), word);
    assert.ok(!/[A-Za-z0-9_-]{43}/.test(all), 'tokens de enlaces');
  });
});
