// AF-36 · Cola de sellos de tiempo: cada consentimiento se sella una vez, los fallos se reintentan y nunca estorban a la firma.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Consent, Studio } from '../../src/domain/types.js';
import { verifyConsent } from '../../src/domain/verify.js';
import type { LogEntry } from '../../src/ops/log.js';
import { HttpTsa } from '../../src/stamp/rfc3161.js';
import { retryAfterMs, STAMP_MAX_ATTEMPTS, stampNext, StampWorker } from '../../src/stamp/worker.js';
import type { StampDeps } from '../../src/stamp/worker.js';
import { fakeDni, sign, testDeps, testStudio } from '../helpers.js';
import type { TestDeps } from '../helpers.js';
import { FakeTsa } from '../tsa.js';
import type { FakeTsaOptions } from '../tsa.js';

let deps: TestDeps;
let studio: Studio;
let tsa: FakeTsa;
let alerts: string[];
let logs: LogEntry[];

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
  setup();
});

function setup(options: FakeTsaOptions = {}): void {
  tsa = new FakeTsa(options);
  alerts = [];
  logs = [];
}
const stampDeps = (over: Partial<StampDeps> = {}): StampDeps => ({
  store: deps.store, pdfs: deps.pdfs, tsa: new HttpTsa({ url: 'https://sellos.example', trust: [tsa.trust] }, tsa.fetch),
  alerts: { alert: async (key, title, detail) => { alerts.push(`${key}|${title}|${detail}`); } }, log: (e) => { logs.push(e); }, ...over,
});
let n = 0;
const signOne = async (now = new Date()): Promise<Consent> => (await sign(deps, studio, { document: fakeDni(++n) }, { now })).consent;
const stampCheck = async (c: Consent) => (await verifyConsent(deps, c)).checks.find((x) => x.name === 'Sello de tiempo');

describe('poner el sello de tiempo', () => {
  it('guarda el PDF sellado aparte, lo anota en el historial y la verificación lo da por bueno', async () => {
    const consent = await signOne();
    assert.equal((await stampCheck(consent))?.result, 'no_consta');
    assert.equal(await stampNext(stampDeps()), true);
    assert.deepEqual((await deps.pdfs.list(consent.id)).map((d) => [d.name, d.kind]).sort(), [[`${consent.id}-sellado.pdf`, 'sellado'], [`${consent.id}.pdf`, 'firmado']]);
    const event = (await deps.store.eventsOf(consent.id)).at(-1);
    assert.deepEqual([event?.kind, event?.data.documento, event?.userName], ['sellado', `${consent.id}-sellado.pdf`, '']);
    const state = await deps.store.stampOf(consent.id);
    assert.deepEqual([state?.status, state?.attempts, state?.authority], ['sellado', 1, 'Sellado de prueba (Autoridad Ficticia)']);
    const report = await verifyConsent(deps, consent);
    assert.ok(report.ok, JSON.stringify(report.checks));
    assert.equal((await stampCheck(consent))?.result, 'bien');
    assert.equal(await stampNext(stampDeps()), false, 'no queda nada por sellar');
  });

  it('a la autoridad solo le llega una huella: ni el documento ni ningún dato', async () => {
    await signOne();
    await stampNext(stampDeps());
    const [request, ...more] = tsa.requests;
    assert.ok(request && !more.length);
    assert.ok(request.body.length < 120, `${request.body.length} bytes`);
    for (const text of ['Ana', '%PDF', fakeDni(n)]) assert.ok(!request.body.toString('latin1').includes(text), text);
  });

  it('primero los más recientes, para que un atraso no retrase a quien acaba de firmar', async () => {
    const old = await signOne(new Date(Date.now() - 86400000));
    const recent = await signOne();
    await stampNext(stampDeps());
    assert.equal((await deps.store.stampOf(recent.id))?.status, 'sellado');
    assert.equal(await deps.store.stampOf(old.id), null);
  });

  it('dos instancias a la vez no sellan dos veces el mismo', async () => {
    const all = [await signOne(), await signOne(), await signOne()];
    const worked = await Promise.all([1, 2, 3, 4].map(() => stampNext(stampDeps())));
    assert.equal(worked.filter(Boolean).length, 3, 'la que sobra no encuentra nada; cuál es depende de la base');
    assert.equal(tsa.requests.length, 3);
    for (const c of all) assert.equal((await deps.store.eventsOf(c.id)).filter((e) => e.kind === 'sellado').length, 1);
  });
});

describe('cuando la autoridad falla', () => {
  it('reintenta cada vez más espaciado y avisa a partir del cuarto intento, sin datos personales', async () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map((a) => retryAfterMs(a) / 60000), [5, 20, 80, 320, 1280, 1440, 1440]);
    setup({ status: 503 });
    const consent = await signOne();
    let now = new Date();
    for (let attempt = 1; attempt <= 4; attempt++) {
      assert.equal(await stampNext(stampDeps(), now), true, `intento ${attempt}`);
      const state = await deps.store.stampOf(consent.id);
      assert.deepEqual([state?.status, state?.attempts], ['error', attempt]);
      assert.equal(alerts.length, attempt >= 4 ? 1 : 0);
      assert.equal(await stampNext(stampDeps(), new Date(now.getTime() + retryAfterMs(attempt) - 1000)), false, 'todavía no toca');
      now = new Date(now.getTime() + retryAfterMs(attempt));
    }
    assert.match(alerts[0] ?? '', /^sello\|No se pueden sellar.*503/s);
    assert.equal(logs.filter((l) => l.event === 'sello_fallido').length, 4);
    for (const text of ['Ana', 'Prueba Ficticia', fakeDni(n)]) assert.ok(!JSON.stringify([alerts, logs]).includes(text), text);
    // La firma sigue siendo válida mientras tanto, y en cuanto la autoridad vuelve se sella.
    const report = await verifyConsent(deps, consent);
    assert.ok(report.ok && (await stampCheck(consent))?.detail.includes('se volverá a intentar solo'));
    tsa.options = {};
    assert.equal(await stampNext(stampDeps(), now), true);
    assert.equal((await stampCheck(consent))?.result, 'bien');
  });

  it('no guarda un sello que no es de ese documento, que está manipulado o de una autoridad desconocida', async () => {
    for (const broken of ['huella', 'peticion', 'firma', 'contenido', 'certificado'] as const) {
      setup({ break: broken });
      const consent = await signOne();
      assert.equal(await stampNext(stampDeps()), true);
      assert.equal((await deps.store.stampOf(consent.id))?.status, 'error', broken);
      assert.equal((await deps.pdfs.list(consent.id)).length, 1, broken);
    }
    setup();
    const consent = await signOne();
    await stampNext(stampDeps({ tsa: new HttpTsa({ url: 'https://sellos.example', trust: ['0'.repeat(64)] }, tsa.fetch) }));
    assert.equal((await deps.store.stampOf(consent.id))?.status, 'error');
  });

  it('un sello a medias por un reinicio se retoma a los diez minutos, y tras muchos intentos se deja', async () => {
    const consent = await signOne();
    const now = new Date();
    assert.ok(await deps.store.claimStamp(now, { maxAttempts: STAMP_MAX_ATTEMPTS, staleBefore: new Date(now.getTime() - 600000) }));
    assert.equal(await stampNext(stampDeps(), new Date(now.getTime() + 9 * 60000)), false);
    assert.equal(await stampNext(stampDeps(), new Date(now.getTime() + 11 * 60000)), true);
    assert.deepEqual([(await deps.store.stampOf(consent.id))?.status, (await deps.store.stampOf(consent.id))?.attempts], ['sellado', 2]);

    setup({ status: 500 });
    const lost = await signOne();
    await stampNext(stampDeps());
    await deps.db.query('UPDATE consent_stamps SET attempts = $2 WHERE consent_id = $1', [lost.id, STAMP_MAX_ATTEMPTS]);
    assert.equal(await stampNext(stampDeps(), new Date(Date.now() + 90 * 86400000)), false);
    // Cuando la autoridad vuelve, `npm run sello -- reintentar` lo pone otra vez en la cola.
    setup();
    await deps.store.failStamp(lost.id, { error: 'agotado', nextAttemptAt: null }, new Date());
    const before = await deps.store.stampCounts();
    assert.ok(before.error >= 1);
    assert.ok(await deps.store.retryStamps(new Date()) >= 1);
    while (await stampNext(stampDeps(), new Date(Date.now() + 1000))) { /* hasta vaciar la cola */ }
    const { sellado, pendiente, error, sin_pedir } = await deps.store.stampCounts();
    assert.deepEqual([pendiente, error, sin_pedir], [0, 0, 0]);
    assert.ok(sellado > before.sellado);
  });
});

describe('la cola en segundo plano', () => {
  it('kick() sella todo lo pendiente, una sola cola a la vez, y stop() la para', async () => {
    for (let i = 0; i < 3; i++) await signOne();
    const worker = new StampWorker(stampDeps({ minIntervalMs: 5 }));
    const first = worker.kick();
    assert.equal(worker.kick(), first, 'no arranca otra');
    await first;
    assert.equal(tsa.requests.length, 3);
    await signOne();
    await worker.kick();
    assert.equal(tsa.requests.length, 4);
    worker.stop();
    await signOne();
    await worker.kick();
    assert.equal(tsa.requests.length, 4);
  });

  it('un fallo de la base no tumba el servidor: se anota y se sigue en la siguiente', async () => {
    await signOne();
    const store = Object.create(deps.store) as typeof deps.store;
    store.claimStamp = async () => { throw new Error('base caída'); };
    await new StampWorker(stampDeps({ store })).kick();
    assert.deepEqual(logs.map((l) => l.event), ['cola_sellos']);
  });
});
