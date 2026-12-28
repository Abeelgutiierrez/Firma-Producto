// AF-9 · Lo que se firma y se anota va cifrado: quien vea la base sin la clave no lee nada de salud.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { KeyRing, loadKeyRing } from '../../src/crypto/keys.js';
import { applyChange } from '../../src/domain/changes.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { PgPdfStorage } from '../../src/storage/pdf-storage.js';
import { PgStore } from '../../src/storage/pg-store.js';
import { encryptPlainData, reencryptAll } from '../../src/storage/reencrypt.js';
import { ACTOR, current, fakeDni, review, sign, TEST_KEYS, testDeps, testStudio, work, yesTo } from '../helpers.js';
import type { TestDeps } from '../helpers.js';

const SECRETS = { salud: 'Alergia ficticia al níquel', valoracion: 'Se usa material sin níquel', nota: 'Observación interna de prueba', reaccion: 'Picor ficticio en la zona' };
let deps: TestDeps;
let studio: Studio;

/** Consentimiento con todo lo que puede llevar datos de salud: respuestas, valoración, sesión y reacción. */
async function complete(): Promise<Consent> {
  const signed = await sign(deps, studio, yesTo({ alergias: SECRETS.salud }));
  const consent = await work(deps, studio, await review(deps, signed.consent, { valoracion: SECRETS.valoracion }), { notes: SECRETS.nota });
  assert.ok('event' in (await applyChange(deps, consent, 'reaccion', { aparicion: '2026-01-02', sintomas: SECRETS.reaccion }, ACTOR)));
  return consent;
}

/** Todo el contenido de la base de datos como texto, como lo vería alguien sin la clave. */
async function dumpDatabase(): Promise<string> {
  const tables = await deps.db.query<{ t: string }>(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'");
  let out = '';
  for (const { t } of tables) out += JSON.stringify(await deps.db.query(`SELECT * FROM ${t}`));
  return out;
}

const withKeys = (keys: KeyRing) => ({ store: new PgStore(deps.db, keys), pdfs: new PgPdfStorage(deps.db, keys) });

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

describe('cifrado de lo firmado y lo anotado (AF-9)', () => {
  it('leyendo la base sin la clave no aparece ningún dato de salud, ni la firma', async () => {
    const consent = await complete();
    const dump = await dumpDatabase();
    for (const [what, text] of Object.entries(SECRETS)) assert.ok(!dump.includes(text), `aparece en claro: ${what}`);
    for (const clue of ['alergia', 'strokes', '"salud"', 'sintomas', '%PDF']) assert.ok(!dump.includes(clue), `aparece «${clue}»`);
    const signed = await deps.store.signedRecord(consent);
    assert.equal(signed?.record.salud.find((h) => h.clave === 'alergias')?.detalle, SECRETS.salud, 'con la clave sí se lee');
    assert.equal((await deps.store.sessionsOf(consent.id))[0]?.notes, SECRETS.nota);
  });

  it('con otra clave no se puede leer nada', async () => {
    const consent = await complete();
    const other = withKeys(KeyRing.parse(KeyRing.generate('test')));
    await assert.rejects(other.store.signedRecord(consent));
    await assert.rejects(other.store.eventsOf(consent.id));
    await assert.rejects(other.store.sessionsOf(consent.id));
    await assert.rejects(other.pdfs.get(consent.id, `${consent.id}.pdf`));
    assert.equal((await verifyConsent(other, consent)).ok, false);
  });

  it('rotación: todo pasa a la clave nueva, la cadena sigue cuadrando y la antigua deja de hacer falta', async () => {
    const consent = await complete();
    const fresh = KeyRing.parse(KeyRing.generate('nueva'));
    const both = KeyRing.parse(`nueva:${fresh.current.key.toString('base64')},test:${TEST_KEYS.current.key.toString('base64')}`);
    assert.deepEqual(await reencryptAll(deps.db, both), {
      changed: { 'cuestionarios de salud': 0, 'copias firmadas': 1, 'documentos PDF': 2, sesiones: 1, hechos: 4 }, broken: [],
    });
    const again = await reencryptAll(deps.db, both);
    assert.ok(Object.values(again.changed).every((n) => n === 0), 'repetirlo no hace nada');
    const report = await verifyConsent(withKeys(fresh), await current(deps, consent));
    assert.ok(report.ok, JSON.stringify(report.checks.filter((c) => c.result === 'mal')));
    await assert.rejects(deps.store.signedRecord(consent), 'la clave antigua ya no sirve');
  });

  it('la rotación no tapa una cadena manipulada: la deja como está y avisa', async () => {
    const consent = await complete();
    const other = await sign(deps, studio, { document: fakeDni(2) });
    await deps.db.tx(async (q) => {
      await q.query("SELECT set_config('firma.cambio_clave', 'on', true)");
      await q.query("UPDATE consent_events SET mac = repeat('0', 64) WHERE consent_id = $1 AND seq = 2", [consent.id]);
    });
    const both = KeyRing.parse(`${KeyRing.generate('nueva')},test:${TEST_KEYS.current.key.toString('base64')}`);
    const result = await reencryptAll(deps.db, both);
    assert.deepEqual(result.broken, [consent.id]);
    const after = withKeys(both);
    assert.equal(await after.store.brokenEvent(consent.id), 2);
    assert.equal(await after.store.brokenEvent(other.consent.id), null);
  });

  it('cifra al arrancar lo que hubiera en claro de versiones anteriores', async () => {
    const consent = await complete();
    await deps.db.query('INSERT INTO consent_health (consent_id, studio_id, payload) VALUES ($1, $2, $3)', [consent.id, studio.id, JSON.stringify({ answers: {}, notes: SECRETS.salud })]);
    assert.ok((await dumpDatabase()).includes(SECRETS.salud));
    assert.equal(await encryptPlainData(deps.db, TEST_KEYS), 1);
    assert.equal(await encryptPlainData(deps.db, TEST_KEYS), 0);
    assert.ok(!(await dumpDatabase()).includes(SECRETS.salud));
  });

  it('rechaza claves mal formadas y exige DATA_KEYS en producción', () => {
    assert.throws(() => KeyRing.parse('corta:' + Buffer.alloc(16).toString('base64')), /32 bytes/);
    assert.throws(() => KeyRing.parse('sin-separador'), /mal formada/);
    assert.throws(() => loadKeyRing({ dataKeys: '', production: true, demo: false, dataDir: 'no-se-usa' }), /Falta DATA_KEYS/);
  });
});
