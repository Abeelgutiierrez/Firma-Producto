// AF-8 · El almacenamiento en Postgres guarda y devuelve exactamente lo mismo, y aísla los estudios.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createConsent, updateAnnex } from '../../src/domain/consents.js';
import { SimulatedMailer, sendBirthday } from '../../src/domain/email.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { testDeps, testStudio, validBody } from '../helpers.js';

let deps: Awaited<ReturnType<typeof testDeps>>;
let studio: Studio;
let other: Studio;

async function sign(st = studio, body = validBody()): Promise<Consent> {
  const r = await createConsent(deps, st, body, { ip: '192.0.2.10', userAgent: 'Prueba/1.0' });
  assert.ok('consent' in r, JSON.stringify(r));
  return r.consent;
}

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  other = testStudio({ id: 'st_otro', slug: 'otro-estudio', name: 'Otro Estudio' });
  await deps.store.saveStudio(studio);
  await deps.store.saveStudio(other);
});

describe('PgStore (AF-8)', () => {
  it('devuelve el consentimiento exactamente como se firmó', async () => {
    const consent = await sign();
    const stored = await deps.store.consentById(consent.id);
    assert.deepEqual(stored, consent);
  });

  it('devuelve copias: cambiar un objeto no cambia la base hasta guardarlo', async () => {
    const s = await deps.store.studioById(studio.id);
    assert.ok(s);
    s.name = 'Cambiado sin guardar';
    assert.equal((await deps.store.studioById(studio.id))?.name, studio.name);
    await deps.store.saveStudio(s);
    assert.equal((await deps.store.studioById(studio.id))?.name, 'Cambiado sin guardar');
  });

  it('aísla los estudios: un estudio no ve ni pisa clientes de otro', async () => {
    const consent = await sign();
    assert.equal(await deps.store.clientById(other.id, consent.clientId), null);
    assert.equal((await deps.store.clientsOf(other.id)).length, 0);
    assert.equal((await deps.store.consentsOf(other.id)).length, 0);
    const client = await deps.store.clientById(studio.id, consent.clientId);
    assert.ok(client);
    await deps.store.saveClient({ ...client, studioId: other.id, firstName: 'Intruso' });
    assert.equal((await deps.store.clientById(studio.id, client.id))?.firstName, client.firstName);
  });

  it('guarda el historial de anexos y no toca lo firmado', async () => {
    const consent = await sign();
    const v2 = await updateAnnex(deps, consent, { brand: ['Marca'], color: ['Negro'], lot: ['L1'], expiry: ['2030-01'], aemps: ['X'] });
    const v3 = await updateAnnex(deps, v2, { brand: ['Marca'], color: ['Rojo'], lot: ['L2'], expiry: ['2030-01'], aemps: ['Y'] });
    const stored = await deps.store.consentById(consent.id);
    assert.equal(stored?.pdfVersion, 3);
    assert.equal(stored?.annex?.inks[0]?.color, 'Rojo');
    assert.equal(stored?.evidence.signHash, consent.evidence.signHash);
    const rows = await deps.db.query<{ pdf_version: number }>('SELECT pdf_version FROM consent_annexes WHERE consent_id = $1 ORDER BY 1', [consent.id]);
    assert.deepEqual(rows.map((r) => r.pdf_version), [2, 3]);
    assert.equal(v3.pdfHash, stored?.pdfHash);
  });

  it('guarda los datos de salud aparte del consentimiento', async () => {
    const consent = await sign(studio, validBody({ healthNotes: 'Nota de salud ficticia' }));
    const [row] = await deps.db.query<{ payload: string }>('SELECT payload FROM consent_health WHERE consent_id = $1', [consent.id]);
    assert.ok(row?.payload);
    assert.equal((await deps.store.consentById(consent.id))?.healthNotes, 'Nota de salud ficticia');
    const cols = await deps.db.query<{ c: string }>(
      "SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'consents'");
    assert.ok(!cols.some((c) => /health/.test(c.c)));
  });

  it('ordena de más reciente a más antiguo', async () => {
    const a = await sign(studio, validBody());
    const b = await createConsent(deps, studio, validBody({ dni: '11111111H' }), { now: new Date(Date.now() + 60_000) });
    assert.ok('consent' in b);
    assert.deepEqual((await deps.store.consentsOf(studio.id)).map((c) => c.id), [b.consent.id, a.id]);
  });

  it('recuerda las felicitaciones de cumpleaños enviadas', async () => {
    const consent = await sign(studio, validBody({ checks: { read: true, privacy: true, marketing: true, images: false } }));
    const client = await deps.store.clientById(studio.id, consent.clientId);
    assert.ok(client?.marketing);
    const year = new Date().getFullYear();
    assert.equal(await deps.store.birthdayMailSent(client.id, year), false);
    const r = await sendBirthday({ ...deps, mailer: new SimulatedMailer(), baseUrl: 'https://firma.example' }, studio, client, { manual: false });
    assert.ok('msg' in r);
    assert.equal(await deps.store.birthdayMailSent(client.id, year), true);
    assert.deepEqual(await deps.store.mailById(studio.id, r.msg.id), r.msg);
    assert.equal(await deps.store.mailById(other.id, r.msg.id), null);
  });
});
