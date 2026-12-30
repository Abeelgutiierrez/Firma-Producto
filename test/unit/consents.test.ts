// AF-35 · Lo que se firma se guarda una sola vez, con su huella y su PDF, y no cambia. Solo datos ficticios.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createConsent, openDocument, signedDocument, submissionKey, validateConsent } from '../../src/domain/consents.js';
import { accepted, hashOf, healthYes, personName, reference } from '../../src/domain/record.js';
import { signableTexts, textsVersion } from '../../src/domain/texts.js';
import type { Studio } from '../../src/domain/types.js';
import { canonicalJson, sha256 } from '../../src/domain/util.js';
import { accept, birthIn, clientOf, fakeDni, minorBody, sign, signBody, supportedBody, TEST_PROFILE, testDeps, testService, testStudio, validBody, yesTo } from '../helpers.js';
import type { TestDeps } from '../helpers.js';

let deps: TestDeps;
let studio: Studio;

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

describe('la huella de lo firmado', () => {
  it('es el SHA-256 de la copia íntegra, que se puede volver a calcular', async () => {
    const { consent, record } = await sign(deps, studio);
    const stored = await deps.store.signedRecord(consent);
    assert.ok(stored?.text);
    assert.equal(sha256(stored.text), consent.signHash);
    assert.deepEqual(JSON.parse(stored.text), JSON.parse(canonicalJson(record)));
    assert.deepEqual(stored.record, JSON.parse(stored.text));
    assert.equal(hashOf(canonicalJson(stored.record)), consent.signHash, 'al volver a escribirla sale la misma');
  });

  it('el JSON canónico no depende del orden de las claves', () => {
    assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] }), canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }));
    assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  });

  it('cambia si cambia cualquier cosa de lo firmado', async () => {
    const now = new Date();
    const hashes = new Set<string>();
    for (const over of [{}, { zone: 'Gemelo' }, accept({ images: true }), yesTo({ alergias: 'Al látex' }), { lang: 'ca' }, { kiosk: true }]) {
      hashes.add((await sign(deps, studio, over, { now })).consent.signHash);
    }
    assert.equal(hashes.size, 6);
  });
});

describe('la copia firmada', () => {
  it('lleva las preguntas, las respuestas y los textos enteros que ha leído', async () => {
    const { record } = await sign(deps, studio, { ...yesTo({ alergias: 'Al látex' }), ...accept({ marketing: true }) });
    assert.equal(record.esquema, 2);
    assert.deepEqual(record.servicio.zona, { pregunta: '¿En qué zona?', respuesta: 'Antebrazo' });
    assert.deepEqual(record.salud.find((h) => h.clave === 'alergias'), { clave: 'alergias', pregunta: '¿Tienes alguna alergia?', respuesta: true, detalle: 'Al látex' });
    assert.equal(healthYes(record).length, 1);
    const texts = signableTexts(TEST_PROFILE, studio, testService(), 'es');
    assert.deepEqual(record.informacion, texts.information);
    assert.ok(record.informacion.every((s) => !/\{\w+\}/.test(s.texto)), 'sin huecos por rellenar');
    assert.ok(record.informacion.at(-1)?.texto.includes('Titular Ficticia, S.L. (B99999997), Calle Falsa, 1, 00000 Ciudad'));
    assert.equal(record.declaraciones[0]?.texto, 'He leído la información sobre tatuaje.');
    assert.equal(accepted(record, 'promociones'), true);
    assert.equal(accepted(record, 'imagenes'), false);
    assert.equal(record.estudio.autorizacion, 'AUT-0000/2026');
    assert.equal(personName(record), 'Ana Prueba Ficticia');
    assert.match(reference(record.id), /^CS-[0-9A-F]{12}$/);
  });

  it('anota cuándo, desde dónde y con qué se firmó, con la hora de España', async () => {
    const { record } = await sign(deps, studio, { kiosk: true }, { ip: '192.0.2.77', userAgent: 'Tableta de prueba', now: new Date('2026-07-01T10:00:00Z') });
    assert.deepEqual(record.evidencias, {
      firmado: '2026-07-01T10:00:00.000Z', hora_local: '01/07/2026 12:00:00 (UTC+02:00)', zona_horaria: 'Europe/Madrid',
      ip: '192.0.2.77', dispositivo: 'Tableta de prueba', lugar: 'mostrador',
    });
  });

  it('un menor firma con su representante y ve el apartado de menores antes de los comunes', async () => {
    const { consent, record } = await signBody(deps, studio, minorBody(15, { maturityCert: true }));
    assert.equal(consent.represented, 'menor');
    assert.equal(consent.ageAtSigning, 15);
    assert.deepEqual(record.representante, { motivo: 'menor', nombre: 'Tutora Ficticia', tipo_documento: 'dni', documento: fakeDni(87654321), relacion: 'Madre', escrito_madurez: true });
    assert.deepEqual(record.firmas.map((f) => f.firmante), ['persona', 'representante']);
    assert.deepEqual(record.informacion.slice(-2).map((s) => s.clave), ['menores', 'proteccion_datos']);
    const adult = await signBody(deps, studio, supportedBody({}, { document: fakeDni(22222222) }));
    assert.equal(adult.consent.represented, 'apoyo');
    assert.ok(!adult.record.informacion.some((s) => s.clave === 'menores'));
  });

  it('en catalán, entera en catalán', async () => {
    const { record } = await sign(deps, studio, { lang: 'ca' });
    assert.equal(record.idioma, 'ca');
    assert.equal(record.servicio.nombre, 'Tatuatge');
    assert.equal(record.salud[0]?.pregunta, 'Tens alguna al·lèrgia?');
    assert.equal(record.informacion[0]?.titulo, 'Apartat «que_es»');
  });

  it('la versión de los textos cambia sola al tocar una palabra', () => {
    const [first, ...rest] = TEST_PROFILE.services;
    assert.ok(first);
    const touched = { ...TEST_PROFILE, services: [{ ...first, label: { es: 'Tatuajes', ca: 'Tatuatge' } }, ...rest] };
    assert.match(textsVersion(TEST_PROFILE), /^prueba-[0-9a-f]{12}$/);
    assert.notEqual(textsVersion(touched), textsVersion(TEST_PROFILE));
    // Un aviso para el equipo no lo firma nadie: no cuenta.
    const note = { ...TEST_PROFILE, services: [{ ...first, staffChecks: [] }, ...rest] };
    assert.equal(textsVersion(note), textsVersion(TEST_PROFILE));
  });
});

describe('el registro', () => {
  it('guarda el consentimiento, la ficha sin comprobar, el PDF y el primer hecho', async () => {
    const { consent } = await sign(deps, studio);
    assert.equal(consent.status, 'pendiente');
    const client = await clientOf(deps, consent);
    assert.equal(client.verifiedAt, null);
    const doc = await signedDocument(deps, consent.id);
    assert.equal(doc?.name, `${consent.id}.pdf`);
    const pdf = await openDocument(deps, consent.id, `${consent.id}.pdf`);
    assert.equal(pdf?.subarray(0, 5).toString(), '%PDF-');
    const [event] = await deps.store.eventsOf(consent.id);
    assert.equal(event?.kind, 'firmado');
    assert.deepEqual(event?.data, { huella_datos: consent.signHash, documento: doc?.name, huella_documento: sha256(pdf ?? '') });
    assert.equal(await openDocument(deps, consent.id, 'no-existe.pdf'), null, 'un documento que falta no se inventa');
  });

  it('no guarda nada si hay errores', async () => {
    assert.ok('errors' in await createConsent(deps, studio, validBody({ firstName: '' })));
    assert.equal((await deps.store.consentsOf(studio.id)).length, 0);
    assert.equal((await deps.store.clientsOf(studio.id)).length, 0);
  });

  it('las promociones no se activan al firmar: antes hay que comprobar quién es', async () => {
    const { consent } = await sign(deps, studio, accept({ marketing: true }));
    assert.equal(consent.permissions.marketing, true);
    assert.equal((await clientOf(deps, consent)).marketing, false);
  });

  it('quien vuelve usa su ficha, y lo que escribe no la cambia hasta que se comprueba', async () => {
    const first = await sign(deps, studio);
    const second = await sign(deps, studio, { phone: '611 111 111', firstName: 'Otra' });
    assert.equal(second.consent.clientId, first.consent.clientId);
    const clients = await deps.store.clientsOf(studio.id);
    assert.deepEqual(clients.map((c) => [c.firstName, c.phone]), [['Ana', '600 000 000']]);
    assert.equal(second.consent.signerName, 'Otra Prueba Ficticia');
  });

  it('si el móvil reenvía lo mismo, no se guarda dos veces', async () => {
    const body = validBody();
    const submission = submissionKey(studio.id, body);
    const [a, b] = await Promise.all([signBody(deps, studio, body, { submission }), signBody(deps, studio, body, { submission })]);
    assert.equal(a.consent.id, b.consent.id);
    assert.equal(a.record.id, b.record.id);
    assert.equal((await deps.store.consentsOf(studio.id)).length, 1);
    assert.notEqual(submissionKey(studio.id, { ...body, zone: 'Otra' }), submission);
    assert.notEqual(submissionKey('st_otro', body), submission);
  });

  it('dos personas distintas que firman a la vez tienen cada una su ficha', async () => {
    const done = await Promise.all([1, 2, 3, 4].map((n) => sign(deps, studio, { document: fakeDni(30000000 + n), birthDate: birthIn(n, 20 + n) })));
    assert.equal(new Set(done.map((d) => d.consent.clientId)).size, 4);
    const v = validateConsent(TEST_PROFILE, studio, validBody());
    assert.ok('form' in v);
  });
});
