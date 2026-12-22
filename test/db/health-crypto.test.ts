// AF-9 · Los datos de salud se guardan cifrados y solo se leen con la clave.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { KeyRing } from '../../src/crypto/keys.js';
import { createConsent, verifyPdf } from '../../src/domain/consents.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { buildConsentPdf } from '../../src/pdf/pdf.js';
import { sha256 } from '../../src/domain/util.js';
import { encryptedHealth, PgStore, reencryptHealth } from '../../src/storage/pg-store.js';
import { TEST_KEYS, testDeps, testStudio, validBody } from '../helpers.js';

const NOTE = 'Alergia ficticia al níquel';
let deps: Awaited<ReturnType<typeof testDeps>>;
let studio: Studio;

async function sign(dni?: string): Promise<Consent> {
  const body = validBody({ healthNotes: NOTE, health: { ...(validBody().health as object), alergias: true }, ...(dni ? { dni } : {}) });
  const r = await createConsent(deps, studio, body, { ip: '192.0.2.20' });
  assert.ok('consent' in r, JSON.stringify(r));
  return r.consent;
}

/** Todo el contenido de la base de datos como texto, como lo vería alguien sin la clave. */
async function dumpDatabase(): Promise<string> {
  const tables = await deps.db.query<{ t: string }>(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'");
  let out = '';
  for (const { t } of tables) out += JSON.stringify(await deps.db.query(`SELECT * FROM ${t}`));
  return out;
}

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

describe('cifrado de los datos de salud (AF-9)', () => {
  it('leyendo la base sin la clave no aparece ningún dato de salud', async () => {
    const consent = await sign();
    const dump = await dumpDatabase();
    assert.ok(!dump.includes(NOTE), 'la nota de salud aparece en claro');
    assert.ok(!dump.includes('"answers"') && !dump.includes('alergias'), 'las respuestas aparecen en claro');
    const stored = await deps.store.consentById(consent.id);
    assert.equal(stored?.healthNotes, NOTE);
    assert.equal(stored?.health.alergias, true);
  });

  it('con otra clave no se puede leer', async () => {
    const consent = await sign();
    const other = new PgStore(deps.db, encryptedHealth(KeyRing.parse(KeyRing.generate('test'))));
    await assert.rejects(other.consentById(consent.id));
  });

  it('detecta un dato manipulado o cambiado de consentimiento', async () => {
    const a = await sign();
    const b = await sign('11111111H');
    await deps.db.query('UPDATE consent_health SET payload = (SELECT payload FROM consent_health WHERE consent_id = $1) WHERE consent_id = $2', [a.id, b.id]);
    await assert.rejects(deps.store.consentById(b.id));
  });

  it('«Verificar integridad» sigue funcionando: lo descifrado genera el mismo PDF', async () => {
    const consent = await sign();
    const stored = await deps.store.consentById(consent.id);
    assert.ok(stored);
    assert.equal(await verifyPdf(deps, stored), true);
    const client = await deps.store.clientById(studio.id, consent.clientId);
    assert.ok(client);
    assert.equal(sha256(await buildConsentPdf(stored, studio, client)), sha256(await buildConsentPdf(consent, studio, client)));
  });

  it('rotación: con la clave nueva delante, keys:rotate vuelve a cifrar y la antigua deja de hacer falta', async () => {
    const consent = await sign();
    const fresh = KeyRing.parse(KeyRing.generate('nueva'));
    const both = KeyRing.parse(`nueva:${fresh.current.key.toString('base64')},test:${TEST_KEYS.current.key.toString('base64')}`);
    assert.equal(await reencryptHealth(deps.db, both), 1);
    assert.equal(await reencryptHealth(deps.db, both), 0);
    const onlyNew = new PgStore(deps.db, encryptedHealth(fresh));
    assert.equal((await onlyNew.consentById(consent.id))?.healthNotes, NOTE);
    await assert.rejects(deps.store.consentById(consent.id));
  });

  it('cifra los datos que estuvieran en claro de antes de AF-9', async () => {
    const consent = await sign();
    await deps.db.query('UPDATE consent_health SET payload = $2 WHERE consent_id = $1', [consent.id, JSON.stringify({ answers: {}, notes: NOTE })]);
    assert.equal(await reencryptHealth(deps.db, TEST_KEYS), 1);
    assert.ok(!(await dumpDatabase()).includes(NOTE));
    assert.equal((await deps.store.consentById(consent.id))?.healthNotes, NOTE);
  });

  it('rechaza claves mal formadas y exige DATA_KEYS en producción', async () => {
    assert.throws(() => KeyRing.parse('corta:' + Buffer.alloc(16).toString('base64')), /32 bytes/);
    assert.throws(() => KeyRing.parse('sin-separador'), /mal formada/);
    const { loadKeyRing } = await import('../../src/crypto/keys.js');
    assert.throws(() => loadKeyRing({ dataKeys: '', production: true, demo: false, dataDir: 'no-se-usa' }), /Falta DATA_KEYS/);
  });
});
