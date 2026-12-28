// AF-10 · Los PDF se guardan cifrados en la base, no se pueden cambiar y se comprueban antes de entregarlos.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { openDocument, PdfIntegrityError, signedDocument } from '../../src/domain/consents.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { sha256 } from '../../src/domain/util.js';
import { insertPdf } from '../../src/storage/pdf-storage.js';
import { review, sign, TEST_KEYS, testDeps, testStudio, work } from '../helpers.js';
import type { TestDeps } from '../helpers.js';

let deps: TestDeps;
let studio: Studio;
let consent: Consent;
let name = '';

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
  consent = (await sign(deps, studio)).consent;
  name = `${consent.id}.pdf`;
});

describe('PDF cifrados (AF-10)', () => {
  it('en la base solo hay texto cifrado, ligado al estudio y al consentimiento', async () => {
    const [row] = await deps.db.query<{ data: string; studio_id: string; consent_id: string }>('SELECT * FROM consent_pdfs WHERE name = $1', [name]);
    assert.ok(row);
    assert.equal(row.studio_id, studio.id);
    assert.equal(row.consent_id, consent.id);
    const doc = await deps.pdfs.get(consent.id, name);
    assert.equal(doc?.bytes.subarray(0, 5).toString(), '%PDF-');
    // Ni el PDF en claro ni el PDF en base64 (comprobar «PDF» a secas fallaba al azar: el base64 cifrado puede contenerlo).
    assert.ok(!row.data.includes('%PDF'));
    assert.ok(!row.data.includes(doc.bytes.subarray(0, 48).toString('base64')));
  });

  it('cada documento lleva su tipo, su sesión y su huella', async () => {
    await work(deps, studio, await work(deps, studio, await review(deps, consent), { more: 'si' }), { reason: 'Lote mal escrito' }, { session: 1 });
    const docs = await deps.pdfs.list(consent.id);
    assert.deepEqual(docs.map((d) => [d.name, d.kind, d.session, d.version]), [
      [name, 'firmado', null, null], [`${consent.id}-justificante-1.pdf`, 'justificante', 1, 1], [`${consent.id}-justificante-1.2.pdf`, 'justificante', 1, 2],
    ]);
    for (const d of docs) assert.equal(sha256((await deps.pdfs.get(consent.id, d.name))!.bytes), d.sha256);
  });

  it('un documento guardado no se puede cambiar, borrar ni sustituir por otro con el mismo nombre', async () => {
    await assert.rejects(deps.db.query("UPDATE consent_pdfs SET data = 'otro' WHERE name = $1", [name]), /solo se pueden añadir/);
    await assert.rejects(deps.db.query('DELETE FROM consent_pdfs WHERE name = $1', [name]), /solo se pueden añadir/);
    const fake = { name, kind: 'firmado' as const, session: null, version: null, bytes: Buffer.from('%PDF-otro'), sha256: sha256('%PDF-otro') };
    await assert.rejects(insertPdf(deps.db, TEST_KEYS, { studioId: studio.id, consentId: consent.id }, fake, new Date().toISOString()));
  });

  it('si alguien lo cambia saltándose la protección, no se entrega', async () => {
    assert.ok(await openDocument(deps, consent.id, name));
    const tamper = (value: string): Promise<unknown> => deps.db.tx(async (q) => {
      await q.query("SELECT set_config('firma.cambio_clave', 'on', true)");
      await q.query('UPDATE consent_pdfs SET data = $2 WHERE name = $1', [name, value]);
    });
    // Ni con la clave correcta: la huella no coincide.
    await tamper(TEST_KEYS.encrypt(Buffer.from('%PDF-1.7 cambiado'), `pdf:${name}`));
    await assert.rejects(openDocument(deps, consent.id, name), PdfIntegrityError);
    await tamper('v1.test.basura');
    await assert.rejects(openDocument(deps, consent.id, name));
  });

  it('solo se encuentra con el consentimiento al que pertenece', async () => {
    const other = (await sign(deps, studio, { firstName: 'Otra' })).consent;
    assert.equal(await deps.pdfs.get(other.id, name), null);
    assert.equal(await openDocument(deps, other.id, name), null);
    assert.equal((await signedDocument(deps, other.id))?.name, `${other.id}.pdf`);
  });
});
