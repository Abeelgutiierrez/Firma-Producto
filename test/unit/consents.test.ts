import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { consentPdf, createConsent, signedPayload, updateAnnex, validateConsent, verifyPdf } from '../../src/domain/consents.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { canonicalJson, sha256 } from '../../src/domain/util.js';
import { testDeps, minorBody, testStudio, validBody } from '../helpers.js';

const NOW = new Date();
let deps: Awaited<ReturnType<typeof testDeps>>;
let studio: Studio;

async function sign(body = validBody(), now = NOW): Promise<Consent> {
  const r = await createConsent(deps, studio, body, { ip: '192.0.2.10', userAgent: 'Navegador de prueba', now });
  if ('errors' in r) throw new Error(JSON.stringify(r.errors));
  return r.consent;
}

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

describe('huella de lo firmado (signHash)', () => {
  it('es el SHA-256 del JSON canónico de todo lo firmado', async () => {
    const consent = await sign();
    const v = validateConsent(studio, validBody(), NOW);
    assert.equal(consent.evidence.signHash, sha256(canonicalJson(signedPayload(studio, consent, v.data))));
    assert.match(consent.evidence.signHash, /^[0-9a-f]{64}$/);
  });

  it('el JSON canónico no depende del orden de las claves', () => {
    assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] }), canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }));
    assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  });

  it('cambia si cambia cualquier dato firmado', async () => {
    const a = await sign();
    const b = await sign(validBody({ zone: 'Gemelo' }));
    assert.notEqual(a.evidence.signHash, b.evidence.signHash);
  });

  it('el anexo regenera el PDF pero no toca la huella de lo firmado', async () => {
    const consent = await sign();
    const updated = await updateAnnex(deps, consent, { brand: ['Marca'], color: ['Negro'], lot: ['L1'], expiry: ['2027-01-15'], aemps: ['1-TAT'], needles: '3RL' });
    assert.equal(updated.evidence.signHash, consent.evidence.signHash);
    assert.equal(updated.pdfVersion, 2);
    assert.notEqual(updated.pdfHash, consent.pdfHash);
    assert.deepEqual(updated.annex?.inks, [{ brand: 'Marca', color: 'Negro', lot: 'L1', expiry: '2027-01-15', aemps: '1-TAT' }]);
    assert.equal(updated.annex?.applicator, 'Artista Uno');
    const stored = await deps.store.consentById(consent.id);
    assert.equal(stored?.pdfVersion, 2);
  });
});

describe('registro del consentimiento', () => {
  it('guarda el consentimiento, la ficha del cliente y el PDF', async () => {
    const consent = await sign();
    assert.equal((await deps.store.consentsOf(studio.id)).length, 1);
    const pdf = await deps.pdfs.get(consent.pdfFile);
    assert.ok(pdf);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(sha256(pdf), consent.pdfHash);
    assert.equal(consent.evidence.ip, '192.0.2.10');
    assert.equal(consent.evidence.consentVersion, 'v1 · 2026-11');
  });

  it('no guarda nada si hay errores', async () => {
    const r = await createConsent(deps, studio, validBody({ firstName: '' }));
    assert.ok('errors' in r);
    assert.equal((await deps.store.consentsOf(studio.id)).length, 0);
    assert.equal((await deps.store.clientsOf(studio.id)).length, 0);
  });

  it('reutiliza la ficha por DNI y vale el último permiso de promociones', async () => {
    await sign(validBody({ checks: { read: true, privacy: true, marketing: true, images: false } }));
    await sign(validBody({ phone: '611111111' }));
    const clients = await deps.store.clientsOf(studio.id);
    assert.equal(clients.length, 1);
    assert.equal(clients[0]?.marketing, false);
    assert.equal(clients[0]?.phone, '611111111');
  });

  it('guarda la firma del representante de un menor', async () => {
    const consent = await sign(minorBody(15, { maturityCert: true }));
    assert.equal(consent.ageAtSigning, 15);
    assert.ok(consent.tutorSignature);
    assert.equal(consent.minor?.maturityCert, true);
  });
});

describe('verificación de integridad del PDF', () => {
  it('da íntegro si el PDF guardado coincide y no íntegro si se ha modificado', async () => {
    const consent = await sign();
    assert.equal(await verifyPdf(deps, consent), true);
    const bytes = await deps.pdfs.get(consent.pdfFile);
    assert.ok(bytes);
    bytes[bytes.length - 10] = (bytes[bytes.length - 10] ?? 0) ^ 1;
    await deps.pdfs.put(consent.pdfFile, bytes, { studioId: consent.studioId, consentId: consent.id });
    assert.equal(await verifyPdf(deps, consent), false);
  });

  it('el mismo consentimiento genera siempre el mismo PDF', async () => {
    const consent = await sign();
    const first = await deps.pdfs.get(consent.pdfFile);
    await deps.pdfs.clear();
    const again = await consentPdf(deps, consent);
    assert.equal(sha256(again), sha256(first ?? Buffer.alloc(0)));
  });
});

describe('almacenamiento', () => {
  it('devuelve copias: cambiar un objeto no lo guarda', async () => {
    const s = await deps.store.studioById(studio.id);
    assert.ok(s);
    s.name = 'Cambiado';
    assert.equal((await deps.store.studioById(studio.id))?.name, 'Estudio de Prueba');
  });

  it('separa los datos de cada estudio', async () => {
    const consent = await sign();
    const other = testStudio({ id: 'st_otro', slug: 'otro' });
    await deps.store.saveStudio(other);
    assert.equal((await deps.store.consentsOf(other.id)).length, 0);
    assert.equal(await deps.store.clientById(other.id, consent.clientId), null);
  });
});
