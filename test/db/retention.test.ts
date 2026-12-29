// AF-25 · Borrado por plazo de conservación con fechas simuladas. Solo datos ficticios.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { applyChange } from '../../src/domain/changes.js';
import { eraseClient, LEGAL_MONTHS } from '../../src/domain/clients.js';
import type { Consent } from '../../src/domain/types.js';
import { todayIso } from '../../src/domain/util.js';
import { cutoff, NO_RETENTION, parseRetention, purgeExpired, purgeHistory, runRetentionJob } from '../../src/storage/retention.js';
import { ACTOR, clientOf, fakeDni, review, sign, testDeps, testStudio, work } from '../helpers.js';

const deps = await testDeps();
const { db, store } = deps;
const studioA = testStudio({ id: 'st_ret_a', slug: 'retencion-a' });
const studioB = testStudio({ id: 'st_ret_b', slug: 'retencion-b' });
const NOW = new Date('2032-03-01T10:00:00Z');
const DAY = 86400000;
const yearsAgo = (y: number, extraDays = 0): Date => new Date(Date.UTC(2032 - y, 2, 1, 10) - extraDays * DAY);
const day = (d: Date): string => todayIso(d);
const POLICY = parseRetention('consentimientos=60,clientes=36,correos=24,accesos=24');

const signAt = async (at: Date, dni = 11111111, studio = studioA): Promise<Consent> =>
  (await sign(deps, studio, { document: fakeDni(dni), birthDate: '1990-01-01' }, { now: at })).consent;
/** Firmado, comprobado y con una sesión el mismo día. */
async function workAt(at: Date, dni = 11111111): Promise<Consent> {
  const consent = await review(deps, await signAt(at, dni), {}, at);
  return work(deps, studioA, consent, { date: day(at) }, { now: at });
}
const count = async (sql: string, params: unknown[] = []): Promise<number> => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, params))[0]?.n);
const exists = async (c: Consent): Promise<boolean> => (await store.consentById(c.id)) !== null;

beforeEach(async () => {
  await store.reset();
  await db.query('DELETE FROM purge_log');
  await store.saveStudio(studioA);
  await store.saveStudio(studioB);
});

describe('plazos de conservación (AF-25)', () => {
  it('lee RETENTION y rechaza lo que no entiende', () => {
    assert.deepEqual(parseRetention(''), NO_RETENTION);
    assert.deepEqual(parseRetention(' consentimientos = 60 , accesos=24'), { ...NO_RETENTION, consentimientos: 60, accesos: 24 });
    assert.throws(() => parseRetention('salud=12'), /tipo desconocido/);
    assert.throws(() => parseRetention('consentimientos=0'), /entero de meses/);
    assert.throws(() => parseRetention('consentimientos=cinco'), /entero de meses/);
    assert.throws(() => parseRetention('consentimientos=35'), /al menos 36 meses/, 'la ley no deja borrarlos antes');
    assert.equal(parseRetention('consentimientos=36').consentimientos, LEGAL_MONTHS);
    assert.equal(cutoff(NOW, 60).toISOString(), '2027-03-01T10:00:00.000Z');
  });

  it('sin plazos no borra datos personales, solo lo técnico caducado', async () => {
    const old = await signAt(yearsAgo(10));
    await store.logAccess({ studioId: studioA.id, userId: null, action: 'ver_consentimiento', target: old.id, ip: null });
    await db.query("INSERT INTO sessions (id_hash, studio_id, user_id, created_at, expires_at) VALUES ('h1', $1, NULL, $2, $3)", [studioA.id, yearsAgo(1).toISOString(), yearsAgo(1, -1).toISOString()]);
    const counts = await purgeExpired(db, NO_RETENTION, NOW);
    assert.equal(await count('consents'), 1);
    assert.equal(await count('consent_pdfs'), 1);
    assert.equal(await count('access_log'), 1);
    assert.equal(await count('sessions'), 0);
    assert.deepEqual(counts, [{ studioId: studioA.id, kind: 'caducados', deleted: 1 }]);
  });

  it('borra el consentimiento vencido con todo lo suyo y respeta el que está en plazo', async () => {
    const expired = await workAt(yearsAgo(5, 1), 22222222);
    const inTerm = await signAt(yearsAgo(5, -1), 33333333);
    const otherStudio = await signAt(yearsAgo(4), 44444444, studioB);
    assert.equal(await count('consent_records'), 3);
    assert.equal(await count('consent_pdfs WHERE consent_id = $1', [expired.id]), 2);

    await purgeExpired(db, POLICY, NOW);
    assert.equal(await exists(expired), false);
    assert.ok(await exists(inTerm));
    assert.ok(await exists(otherStudio));
    for (const table of ['consent_pdfs', 'consent_records', 'consent_events', 'work_sessions']) assert.equal(await count(`${table} WHERE consent_id = $1`, [expired.id]), 0, table);
    assert.equal(await count('consent_pdfs'), 2);
  });

  it('el plazo cuenta desde la última sesión o la última reacción, no desde la firma', async () => {
    // Firmado hace seis años, pero con una segunda sesión hace cuatro.
    const at = yearsAgo(6);
    const reviewed = await review(deps, await signAt(at, 22222222), {}, at);
    const first = await work(deps, studioA, reviewed, { date: day(at), more: 'si' }, { now: at });
    await work(deps, studioA, first, { date: day(yearsAgo(4)) }, { now: yearsAgo(4) });
    // Terminado hace seis años y con una reacción hace cuatro.
    const reacted = await workAt(at, 33333333);
    assert.ok('event' in await applyChange(deps, reacted, 'reaccion', { aparicion: day(yearsAgo(4)), sintomas: 'Picor ficticio', atencion: 'no' }, ACTOR, yearsAgo(4)));
    const plain = await workAt(at, 44444444);

    await purgeExpired(db, POLICY, NOW);
    assert.ok(await exists(first), 'por la segunda sesión');
    assert.ok(await exists(reacted), 'por la reacción');
    assert.equal(await exists(plain), false);
    // Un año y un día después ya no queda nada que obligue a guardarlos.
    await purgeExpired(db, POLICY, new Date(NOW.getTime() + 367 * DAY));
    assert.equal(await count('consents'), 0);
  });

  it('borra al cliente sin consentimientos e inactivo, con sus correos; no al que sigue en plazo', async () => {
    const c1 = await signAt(yearsAgo(9), 55555555);
    const c2 = await signAt(yearsAgo(2), 66666666);
    await purgeExpired(db, POLICY, NOW);
    // El primer cliente pierde su consentimiento (9 años) y lleva 9 años sin actividad: se borra.
    assert.equal(await store.clientById(studioA.id, c1.clientId), null);
    const keep = await store.clientById(studioA.id, c2.clientId);
    assert.ok(keep);
    // Un cliente sin consentimientos pero actualizado hace un año se queda.
    await store.saveClient({ ...keep, id: 'cl_reciente', dni: fakeDni(77777777), updatedAt: yearsAgo(1).toISOString() });
    await purgeExpired(db, POLICY, NOW);
    assert.ok(await store.clientById(studioA.id, 'cl_reciente'));
  });

  it('borra correos y registro de accesos vencidos, aunque el registro solo admita añadir', async () => {
    const c = await signAt(yearsAgo(1));
    await db.query(`INSERT INTO mails (id, studio_id, client_id, kind, manual, recipient, subject, html, created_at, year, status)
      VALUES ('em_viejo', $1, $2, 'cumpleaños', true, 'ana@persona.example', 's', 'h', $3, 2029, 'enviado'),
             ('em_nuevo', $1, $2, 'cumpleaños', true, 'ana@persona.example', 's', 'h', $4, 2031, 'enviado')`,
    [studioA.id, c.clientId, yearsAgo(3).toISOString(), yearsAgo(1).toISOString()]);
    await db.query("INSERT INTO access_log (studio_id, action, target, at) VALUES ($1, 'ver_consentimiento', 'x', $2), ($1, 'ver_consentimiento', 'y', $3)",
      [studioA.id, yearsAgo(3).toISOString(), yearsAgo(1).toISOString()]);
    await purgeExpired(db, POLICY, NOW);
    assert.deepEqual((await db.query<{ id: string }>('SELECT id FROM mails')).map((r) => r.id), ['em_nuevo']);
    assert.deepEqual((await db.query<{ target: string }>('SELECT target FROM access_log')).map((r) => r.target), ['y']);
    // Fuera de la purga, el registro sigue sin admitir borrados.
    await assert.rejects(db.query('DELETE FROM access_log'), /solo admite añadir/);
  });

  it('deja constancia sin datos personales', async () => {
    await signAt(yearsAgo(6), 88888888);
    await purgeExpired(db, POLICY, NOW);
    const history = await purgeHistory(db);
    const kinds = history.map((h) => `${h.studioId}:${h.kind}:${h.deleted}`).sort();
    assert.deepEqual(kinds, [`${studioA.id}:clientes:1`, `${studioA.id}:consentimientos:1`, `${studioA.id}:pdfs:1`]);
    assert.ok(history.every((h) => h.at === NOW.toISOString() && h.policy.includes('consentimientos=60')));
    const raw = JSON.stringify(await db.query('SELECT * FROM purge_log'));
    assert.ok(!raw.includes('persona.example') && !raw.includes(fakeDni(88888888)) && !raw.includes('cl_') && !raw.includes('cs_'));
  });

  it('la simulación cuenta lo que borraría y no borra nada', async () => {
    await signAt(yearsAgo(6));
    const counts = await purgeExpired(db, POLICY, NOW, { dryRun: true });
    assert.ok(counts.some((c) => c.kind === 'consentimientos' && c.deleted === 1));
    assert.equal(await count('consents'), 1);
    assert.equal(await count('purge_log'), 0);
  });

  it('la tarea queda registrada en job_runs y es repetible', async () => {
    await signAt(yearsAgo(6));
    assert.equal(await runRetentionJob(db, POLICY, NOW), 3);
    assert.equal(await runRetentionJob(db, POLICY, NOW), 0);
    const runs = await db.query<{ status: string; sent: number }>("SELECT status, sent FROM job_runs WHERE job = 'conservación' ORDER BY id");
    assert.deepEqual(runs.map((r) => [r.status, r.sent]), [['correcta', 3], ['correcta', 0]]);
  });
});

describe('fichas bloqueadas (AF-40)', () => {
  /** Firmó, se le trabajó y después pidió que se borraran sus datos. */
  async function blockedClient(at: Date, asked: Date): Promise<Consent> {
    const consent = await workAt(at);
    const plan = await eraseClient(deps, await clientOf(deps, consent), null, asked);
    assert.equal(plan.action, 'bloquear');
    return consent;
  }

  it('sin ningún plazo configurado, se borran al cumplir el mínimo legal', async () => {
    const consent = await blockedClient(yearsAgo(3, -10), yearsAgo(2));
    await purgeExpired(db, NO_RETENTION, NOW);
    assert.ok(await exists(consent), `faltan diez días para los ${LEGAL_MONTHS} meses`);
    await purgeExpired(db, NO_RETENTION, new Date(NOW.getTime() + 11 * DAY));
    assert.equal(await exists(consent), false);
    assert.equal(await count('clients'), 0);
    assert.equal(await count('consent_pdfs'), 0);
  });

  it('un plazo configurado más largo también vale para ellas', async () => {
    const consent = await blockedClient(yearsAgo(4), yearsAgo(3, -5));
    await purgeExpired(db, POLICY, NOW);
    assert.ok(await exists(consent));
  });

  it('si la persona vuelve, lo de antes se borra a su tiempo y lo nuevo se queda', async () => {
    const old = await blockedClient(yearsAgo(3, 5), yearsAgo(2));
    const back = await signAt(yearsAgo(1));
    assert.equal(back.clientId, old.clientId);
    await review(deps, back, {}, yearsAgo(1));
    await purgeExpired(db, NO_RETENTION, NOW);
    assert.equal(await exists(old), false);
    assert.ok(await exists(back));
    assert.ok(await store.clientById(studioA.id, back.clientId));
  });
});
