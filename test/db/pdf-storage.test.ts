// AF-10 · Los PDFs firmados se guardan cifrados en la base, se comprueban al leerlos y el enlace del cliente caduca.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { KeyRing } from '../../src/crypto/keys.js';
import { consentPdf, createConsent, PdfIntegrityError, PUBLIC_LINK_DAYS, publicLinkExpired } from '../../src/domain/consents.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { PgPdfStorage, reencryptPdfs } from '../../src/storage/pdf-storage.js';
import { TEST_KEYS, testDeps, testStudio, validBody } from '../helpers.js';

let deps: Awaited<ReturnType<typeof testDeps>>;
let studio: Studio;

async function sign(now?: Date): Promise<Consent> {
  const r = await createConsent(deps, studio, validBody(), now ? { now } : {});
  assert.ok('consent' in r, JSON.stringify(r));
  return r.consent;
}

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

describe('PDFs cifrados (AF-10)', () => {
  it('en la base solo hay texto cifrado, ligado al estudio y al consentimiento', async () => {
    const consent = await sign();
    const [row] = await deps.db.query<{ data: string; studio_id: string; consent_id: string }>('SELECT * FROM consent_pdfs WHERE name = $1', [consent.pdfFile]);
    assert.ok(row);
    assert.equal(row.studio_id, studio.id);
    assert.equal(row.consent_id, consent.id);
    const bytes = await deps.pdfs.get(consent.pdfFile);
    assert.equal(bytes?.subarray(0, 5).toString(), '%PDF-');
    // Ni el PDF en claro ni el PDF en base64 (comprobar «PDF» a secas fallaba al azar: el base64 cifrado puede contenerlo).
    assert.ok(!row.data.includes('%PDF'));
    assert.ok(!row.data.includes(bytes.subarray(0, 48).toString('base64')));
  });

  it('sin la clave no se puede leer', async () => {
    const consent = await sign();
    const other = new PgPdfStorage(deps.db, KeyRing.parse(KeyRing.generate('test')));
    await assert.rejects(other.get(consent.pdfFile));
  });

  it('al leerlo se comprueba su huella y no se entrega si no coincide', async () => {
    const consent = await sign();
    assert.equal((await consentPdf(deps, consent)).subarray(0, 5).toString(), '%PDF-');
    await deps.pdfs.put(consent.pdfFile, Buffer.from('%PDF-1.7 cambiado'), { studioId: studio.id, consentId: consent.id });
    await assert.rejects(consentPdf(deps, consent), PdfIntegrityError);
  });

  it('un estudio no puede sobrescribir el PDF de otro', async () => {
    const consent = await sign();
    const before = await deps.pdfs.get(consent.pdfFile);
    await deps.store.saveStudio(testStudio({ id: 'st_otro', slug: 'otro' }));
    await deps.pdfs.put(consent.pdfFile, Buffer.from('%PDF-otro'), { studioId: 'st_otro', consentId: consent.id });
    assert.deepEqual(await deps.pdfs.get(consent.pdfFile), before);
  });

  it(`el enlace del cliente caduca a los ${PUBLIC_LINK_DAYS} días`, async () => {
    const consent = await sign(new Date(Date.now() - (PUBLIC_LINK_DAYS + 1) * 86400000));
    assert.equal(publicLinkExpired(consent), true);
    assert.equal(publicLinkExpired(await sign()), false);
  });

  it('la rotación de claves también vuelve a cifrar los PDFs', async () => {
    const consent = await sign();
    const fresh = KeyRing.generate('nueva');
    const both = KeyRing.parse(`${fresh},test:${TEST_KEYS.current.key.toString('base64')}`);
    assert.equal(await reencryptPdfs(deps.db, both), 1);
    assert.equal(await reencryptPdfs(deps.db, both), 0);
    const onlyNew = new PgPdfStorage(deps.db, KeyRing.parse(fresh));
    assert.equal((await onlyNew.get(consent.pdfFile))?.subarray(0, 5).toString(), '%PDF-');
  });
});
