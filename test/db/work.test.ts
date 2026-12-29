// AF-39, AF-41 · Registro de cada sesión: productos y lotes, justificante, correcciones y libro de registro.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { clientDocuments } from '../../src/domain/copy.js';
import type { FormErrors } from '../../src/domain/consents.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { sha256, todayIso } from '../../src/domain/util.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { draftFor, recordSession } from '../../src/domain/work.js';
import { ConflictError } from '../../src/storage/store.js';
import { ACTOR, birthIn, current, fakeDni, fakeSignature, review, sessionBody, sign, testDeps, testStudio, work } from '../helpers.js';
import type { Body, TestDeps } from '../helpers.js';
import { pdfText, says } from '../pdf.js';

let deps: TestDeps;
let studio: Studio;

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

const ready = async (over: Body = {}): Promise<Consent> => review(deps, (await sign(deps, studio, over)).consent);

/** Intenta registrar la sesión y devuelve los errores del formulario. */
async function errorsOf(consent: Consent, over: Body, opts: { session?: number; now?: Date } = {}): Promise<FormErrors> {
  const signed = await deps.store.signedRecord(consent);
  const draft = draftFor(await deps.store.sessionsOf(consent.id), opts.session ?? null);
  assert.ok(signed && draft);
  const r = await recordSession(deps, studio, consent, signed.record, draft, sessionBody(consent.service, over), ACTOR, opts.now);
  assert.ok('errors' in r, 'se ha registrado y no debía');
  assert.equal((await current(deps, consent)).status, consent.status, 'un error no cambia el estado');
  return r.errors;
}
const day = (days: number): string => todayIso(new Date(Date.now() + days * 86400000));

describe('registrar una sesión', () => {
  it('guarda productos, justificante y hecho, y deja el consentimiento terminado', async () => {
    const consent = await work(deps, studio, await ready(), { notes: 'Observación ficticia' });
    assert.equal(consent.status, 'terminado');
    const [w, ...rest] = await deps.store.sessionsOf(consent.id);
    assert.ok(w && !rest.length);
    assert.deepEqual([w.session, w.version, w.date, w.applicator, w.createdBy, w.notes], [1, 1, todayIso(), 'Artista Uno', ACTOR.name, 'Observación ficticia']);
    assert.deepEqual(w.products, [{ brand: 'Marca Ficticia', name: 'Negro de prueba', lot: 'L-001', expiry: '2099-01-31', registration: '901-PE' }]);
    assert.deepEqual(w.fields.map((f) => f.clave), ['agujas']);

    const name = `${consent.id}-justificante-1.pdf`;
    assert.equal(w.document, name);
    const doc = await deps.pdfs.get(consent.id, name);
    assert.ok(doc);
    const event = (await deps.store.eventsOf(consent.id)).at(-1);
    assert.equal(event?.kind, 'sesion');
    assert.equal(event?.data.huella_documento, sha256(doc.bytes));
    assert.equal(event?.data.quedan_sesiones, false);
    const text = await pdfText(doc.bytes);
    // Lo que exige el art. 5.3 del Decret 90/2008: establecimiento y autorización, aplicador, fecha, productos y cuidados.
    for (const s of [studio.name, studio.authorization, 'Artista Uno', 'Marca Ficticia', 'Negro de prueba', 'L-001', '901-PE', 'Cuidados']) assert.ok(says(text, s), s);
    assert.ok(!text.includes('Observación ficticia'), 'las notas del equipo no van en el justificante');
    assert.ok((await verifyConsent(deps, consent)).ok);
  });

  it('con más sesiones por hacer queda en curso, y antes de la siguiente hay que preguntar por la salud', async () => {
    let consent = await work(deps, studio, await ready(), { more: 'si' });
    assert.equal(consent.status, 'en_curso');
    assert.ok((await errorsOf(consent, { healthOk: '' })).healthOk);
    consent = await work(deps, studio, consent, { lot: ['L-002'] });
    assert.equal(consent.status, 'terminado');
    assert.deepEqual((await deps.store.sessionsOf(consent.id)).map((w) => [w.session, w.version, w.products[0]?.lot]), [[1, 1, 'L-001'], [2, 1, 'L-002']]);
    assert.equal((await deps.store.eventsOf(consent.id)).at(-1)?.data.salud_sin_cambios, true);
    assert.ok((await verifyConsent(deps, consent)).ok);
  });

  it('avisa de cada dato que falta o no cuadra', async () => {
    const consent = await ready();
    const cases: Array<[Body, string, RegExp]> = [
      [{ date: '' }, 'date', /Escribe la fecha/],
      [{ date: '2026-02-30' }, 'date', /Escribe la fecha/],
      [{ date: day(1) }, 'date', /posterior a hoy/],
      [{ date: day(-1) }, 'date', /anterior a la firma/],
      [{ applicator: '' }, 'applicator', /Elige quién/],
      [{ applicator: 'Alguien de fuera' }, 'applicator', /Elige quién/],
      [{ brand: [], name: [], lot: [], expiry: [], registration: [] }, 'products', /al menos un producto con su lote/],
      [{ lot: [''] }, 'products', /Completa lote en la fila 1/],
      [{ brand: ['', ''], name: ['', 'Rojo'], lot: ['', 'L-3'], expiry: [], registration: [] }, 'products', /Completa marca en la fila 1/],
      [{ expiry: ['ayer'] }, 'products', /no es una fecha válida/],
      [{ expiry: [day(-1)] }, 'products', /caducó el/],
      [{ name: ['Чёрный'] }, 'products', /letras latinas/],
      [{ f_agujas: 'игла' }, 'f_agujas', /letras latinas/],
    ];
    for (const [over, field, message] of cases) assert.match((await errorsOf(consent, over))[field] ?? '', message, JSON.stringify(over));
    assert.equal((await deps.store.sessionsOf(consent.id)).length, 0);
  });

  it('la fecha de la firma es la de España, aunque en UTC sea el día anterior', async () => {
    const signedAt = new Date('2026-06-01T22:30:00Z'); // 0:30 del día 2
    const { consent } = await sign(deps, studio, {}, { now: signedAt });
    const done = await review(deps, consent, {}, signedAt);
    assert.match((await errorsOf(done, { date: '2026-06-01' }, { now: new Date('2026-06-02T10:00:00Z') })).date ?? '', /anterior a la firma \(02\/06\/2026\)/);
    assert.equal((await work(deps, studio, done, { date: '2026-06-02' }, { now: new Date('2026-06-02T10:00:00Z') })).status, 'terminado');
  });

  it('un servicio sin productos solo pide sus datos, y las respuestas van en el idioma de quien firmó', async () => {
    const consent = await ready({ service: 'laser', lang: 'ca' });
    const errors = await errorsOf(consent, { f_aparato: '', f_modo: 'inventado' });
    assert.deepEqual([errors.f_aparato, errors.f_modo], ['Falta este dato', 'Falta este dato']);
    const done = await work(deps, studio, consent, { brand: ['No toca'], name: ['No toca'], lot: ['X'] });
    const [w] = await deps.store.sessionsOf(done.id);
    assert.deepEqual(w?.products, []);
    assert.deepEqual(w?.fields.map((f) => [f.clave, f.pregunta]), [['aparato', 'Aparell'], ['modo', 'Mode']]);
    assert.equal(w?.fields[1]?.respuesta, 'Suau');
  });

  it('dos personas a la vez: se guarda una, y la otra se entera', async () => {
    const consent = await ready();
    const results = await Promise.allSettled([work(deps, studio, consent, { lot: ['A'] }), work(deps, studio, consent, { lot: ['B'] })]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    const failed = results.find((r) => r.status === 'rejected');
    assert.ok(failed?.reason instanceof ConflictError);
    assert.equal((await deps.store.sessionsOf(consent.id)).length, 1);
    assert.equal((await deps.pdfs.list(consent.id)).length, 2, 'el PDF de la que no se ha guardado tampoco se queda');
  });

  it('no se puede registrar sin comprobar antes, ni después de revocarlo', async () => {
    const { consent } = await sign(deps, studio);
    await assert.rejects(work(deps, studio, consent), ConflictError);
    await deps.store.addEvent(consent, { status: 'revocado', event: { kind: 'revocado', at: new Date().toISOString(), actor: ACTOR, data: {} } });
    await assert.rejects(work(deps, studio, consent), ConflictError);
    assert.equal((await deps.store.sessionsOf(consent.id)).length, 0);
  });
});

describe('corregir una sesión', () => {
  it('exige el motivo y guarda otra versión sin tocar la anterior', async () => {
    const consent = await work(deps, studio, await ready());
    assert.ok((await errorsOf(consent, { lot: ['L-009'] }, { session: 1 })).reason);
    await work(deps, studio, consent, { lot: ['L-009'], reason: 'El lote estaba mal copiado' }, { session: 1 });
    const versions = await deps.store.sessionsOf(consent.id);
    assert.deepEqual(versions.map((w) => [w.session, w.version, w.products[0]?.lot, w.document]), [
      [1, 1, 'L-001', `${consent.id}-justificante-1.pdf`], [1, 2, 'L-009', `${consent.id}-justificante-1.2.pdf`],
    ]);
    const event = (await deps.store.eventsOf(consent.id)).at(-1);
    assert.equal(event?.data.correccion, 'El lote estaba mal copiado');
    // A la persona solo se le enseña el justificante bueno.
    assert.deepEqual(clientDocuments(await deps.pdfs.list(consent.id)).map((d) => d.name), [`${consent.id}.pdf`, `${consent.id}-justificante-1.2.pdf`]);
    assert.ok((await verifyConsent(deps, await current(deps, consent))).ok);
  });

  it('conserva a quien lo hizo aunque ya no esté en la lista del estudio, y no admite sesiones que no existen', async () => {
    const consent = await work(deps, studio, await ready());
    const other = await ready();
    studio = { ...studio, artistServices: { 'Artista Uno': ['laser'] } };
    assert.ok((await errorsOf(other, { applicator: 'Artista Uno' })).applicator, 'ya no hace tatuajes');
    studio = { ...studio, artists: ['Artista Dos'] };
    await work(deps, studio, consent, { reason: 'Falta un dato' }, { session: 1 });
    assert.ok((await errorsOf(await current(deps, consent), { applicator: 'Alguien de fuera', reason: 'x' }, { session: 1 })).applicator);
    assert.equal(draftFor(await deps.store.sessionsOf(consent.id), 7), null);
  });
});

describe('libro de registro (Decret 90/2008, art. 10.3)', () => {
  it('sale la última versión de cada sesión, y se busca por persona, lote o fecha', async () => {
    const one = await work(deps, studio, await ready({ firstName: 'Berta', lastName: 'Ficticia Uno', document: fakeDni(1) }), { more: 'si', lot: ['LOTE-A'] });
    await work(deps, studio, one, { lot: ['LOTE-B'], reason: 'Lote mal copiado', more: 'si' }, { session: 1 });
    await work(deps, studio, await ready({ firstName: 'Carles', lastName: 'Fictici Dos', document: fakeDni(2) }), { lot: ['LOTE-C'], applicator: 'Artista Dos' });
    const lots = async (f: Partial<Parameters<typeof deps.store.register>[1]>): Promise<Array<string | undefined>> =>
      (await deps.store.register(studio.id, f)).rows.map((r) => r.products[0]?.lot).sort();
    assert.deepEqual(await lots({}), ['LOTE-B', 'LOTE-C']);
    for (const [q, expected] of [['lote-b', ['LOTE-B']], ['BERTA', ['LOTE-B']], [fakeDni(2), ['LOTE-C']], ['artista dos', ['LOTE-C']], ['marca ficticia', ['LOTE-B', 'LOTE-C']], ['lote-a', []]] as const) {
      assert.deepEqual(await lots({ q }), [...expected], q);
    }
    assert.deepEqual(await lots({ from: day(1) }), []);
    assert.deepEqual(await lots({ from: day(0), to: day(0) }), ['LOTE-B', 'LOTE-C']);
    assert.deepEqual((await deps.store.register('st_otro', {})).rows, []);
    // Para no volver a escribirlos: los últimos primero, sin repetir y solo de ese servicio.
    assert.deepEqual((await deps.store.recentProducts(studio.id, 'tatuaje')).map((p) => p.lot), ['LOTE-C', 'LOTE-B', 'LOTE-A']);
    assert.deepEqual(await deps.store.recentProducts(studio.id, 'laser'), []);
  });

  it('un menor sale con sus datos, no con los de quien firmó con él', async () => {
    const { consent } = await sign(deps, studio, {
      birthDate: birthIn(-40, 16), firstName: 'Menor', lastName: 'Ficticio', document: fakeDni(3),
      guardian: { name: 'Tutora Ficticia', documentType: 'dni', document: fakeDni(4), relation: 'Madre', maturityCert: false }, guardianSignature: fakeSignature(11),
    });
    await work(deps, studio, await review(deps, consent));
    const [row] = (await deps.store.register(studio.id, {})).rows;
    assert.equal(row?.signerName, 'Menor Ficticio');
    assert.equal(row?.signerDocument, fakeDni(3));
  });
});
