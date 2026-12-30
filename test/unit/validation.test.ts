// AF-38 · Validación del formulario en el servidor. Solo datos ficticios.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateConsent } from '../../src/domain/consents.js';
import type { ConsentForm, FormErrors } from '../../src/domain/consents.js';
import { cleanDocument, documentType, isTaxId } from '../../src/domain/identity.js';
import { hasForeignLetters, toPrintable } from '../../src/domain/latin.js';
import { normalizeSignature, signatureProblem, signatureSvg } from '../../src/domain/signature.js';
import type { Signature } from '../../src/domain/types.js';
import type { BusinessProfile } from '../../src/profile/types.js';
import { accept, birthIn, fakeDni, fakeSignature, minorBody, supportedBody, TEST_PROFILE, testStudio, validBody, yesTo } from '../helpers.js';
import type { Body } from '../helpers.js';

const studio = testStudio();
const check = (body: Body, profile: BusinessProfile = TEST_PROFILE, now?: Date) => validateConsent(profile, studio, body, now);
const errorsOf = (body: Body, profile?: BusinessProfile): FormErrors => {
  const v = check(body, profile);
  return 'errors' in v ? v.errors : {};
};
const formOf = (body: Body, profile?: BusinessProfile): ConsentForm => {
  const v = check(body, profile);
  assert.ok('form' in v, JSON.stringify(v));
  return v.form;
};

describe('la persona y el servicio', () => {
  it('acepta un formulario completo de una persona adulta y ordena lo que escribe', () => {
    const form = formOf(validBody({ firstName: '  Ana ', document: '12345678-z', email: 'Ana@Persona.EXAMPLE' }));
    assert.equal(form.person.firstName, 'Ana');
    assert.equal(form.person.document, '12345678Z');
    assert.equal(form.person.documentType, 'dni');
    assert.equal(form.person.email, 'ana@persona.example');
    assert.equal(form.age, 30);
    assert.equal(form.guardian, null);
    assert.deepEqual(form.fields, [{ key: 'tamano', question: 'Tamaño', answer: 'Pequeño' }, { key: 'referencia', question: 'Referencia', answer: '' }]);
  });

  it('exige los campos obligatorios, uno a uno', () => {
    const errors = errorsOf({});
    for (const key of ['firstName', 'lastName', 'document', 'birthDate', 'phone', 'service', 'zone', 'artist', 'checks.read', 'checks.privacy', 'signature']) assert.ok(errors[key], key);
    const more = errorsOf(validBody({ description: '', fields: {}, health: {} }));
    assert.deepEqual(Object.keys(more).sort(), ['description', 'fields.tamano', 'health.alergias', 'health.diabetes', 'health.medicacion']);
    assert.equal(errorsOf(validBody({ email: '' })).email, undefined, 'el correo es voluntario');
    assert.deepEqual(errorsOf(validBody({ service: 'piercing', description: '' })), {}, 'la descripción solo si el servicio la pide');
  });

  it('nada de lo que llegue rompe la validación', () => {
    for (const body of [null, 'texto', 7, [], { health: [], checks: 'si', guardian: 3, fields: null, signature: 'x' }, { firstName: { a: 1 }, birthDate: ['2000-01-01'] }]) {
      const v = validateConsent(TEST_PROFILE, studio, body);
      assert.ok('errors' in v && v.errors.firstName);
    }
  });

  it('comprueba la letra del DNI y del NIE y admite otros documentos', () => {
    const type = (doc: string, chosen = 'dni'): string | null => documentType(cleanDocument(doc), chosen);
    assert.equal(type('12.345.678-Z'), 'dni');
    assert.equal(type('x1234567l'), 'nie');
    assert.equal(type('Y1234567X'), 'nie');
    assert.equal(type('12345678A'), null, 'letra que no corresponde');
    assert.equal(type('1234567Z'), null, 'falta una cifra');
    assert.equal(type('PAB123456'), null, 'un pasaporte no es un DNI');
    assert.equal(type('PAB 123456', 'otro'), 'otro');
    assert.equal(type('12345678Z', 'otro'), 'dni', 'un DNI es un DNI aunque se elija «otro»');
    assert.equal(type('12', 'otro'), null);
    assert.match(errorsOf(validBody({ document: '12345678A' })).document ?? '', /letra no corresponde/);
    assert.match(errorsOf(validBody({ document: '??', documentType: 'otro' })).document ?? '', /número del documento/);
  });

  it('un documento vacío pide escribirlo, no revisar la letra', () => {
    assert.equal(errorsOf(validBody({ document: ' ' })).document, 'Escribe tu documento');
  });

  it('el NIF de un negocio lleva bien su control', () => {
    for (const ok of ['B00000000', 'A58818501', 'B99999997', 'P0800000B', '12345678Z', 'X1234567L']) assert.ok(isTaxId(ok), ok);
    for (const bad of ['', '123', 'B99999999', 'A58818502', '12345678A', 'I00000000', 'B0000000']) assert.ok(!isTaxId(bad), bad);
  });

  it('rechaza fechas imposibles y edades que no pueden ser', () => {
    for (const birthDate of ['', '14/03/1990', '1990-02-31', '1850-01-01', birthIn(1, 0)]) assert.ok(errorsOf(validBody({ birthDate })).birthDate, birthDate);
  });

  it('la edad es la que tiene hoy en España', () => {
    // 23:30 UTC del 30 de junio: en España ya es 1 de julio y hoy cumple 18.
    const night = new Date('2026-06-30T23:30:00Z');
    const form = check(validBody({ birthDate: '2008-07-01' }), TEST_PROFILE, night);
    assert.ok('form' in form && form.form.age === 18);
    const before = check(validBody({ birthDate: '2008-07-02' }), TEST_PROFILE, night);
    assert.ok('errors' in before && before.errors['guardian.name'], 'con 17 hace falta representante');
  });

  it('solo los servicios que ofrece el estudio, y con su edad mínima', () => {
    const only = testStudio({ services: ['piercing'] });
    const v = validateConsent(TEST_PROFILE, only, validBody());
    assert.ok('errors' in v && v.errors.service === 'Elige un servicio');
    assert.equal(errorsOf(minorBody(17, {}, { service: 'laser', fields: { antiguedad: '3' }, health: { fotosensible: false } })).service, 'Láser: solo a partir de 18 años');
    assert.equal(errorsOf(minorBody(13, { maturityCert: true })).service, 'Tatuaje: solo a partir de 14 años');
  });

  it('solo las opciones de cada campo y las personas del estudio', () => {
    assert.ok(errorsOf(validBody({ fields: { tamano: 'gigante' } }))['fields.tamano']);
    assert.ok(errorsOf(validBody({ artist: 'Persona Desconocida' })).artist);
    assert.equal(formOf(validBody({ fields: { tamano: 'grande', referencia: 'R-7' } })).fields[1]?.answer, 'R-7');
    const team = testStudio({ artistServices: { 'Artista Dos': ['piercing'] } });
    const chooses = (body: Record<string, unknown>): string | undefined => {
      const v = validateConsent(TEST_PROFILE, team, validBody(body));
      return 'errors' in v ? v.errors.artist : undefined;
    };
    assert.ok(chooses({ artist: 'Artista Dos' }), 'no hace tatuajes');
    assert.equal(chooses({ artist: 'Artista Dos', service: 'piercing' }), undefined);
    assert.equal(chooses({ artist: 'Artista Uno' }), undefined, 'sin nada marcado, los hace todos');
    const alone = validateConsent(TEST_PROFILE, testStudio({ artists: [] }), validBody({ artist: 'Cualquiera' }));
    assert.ok('form' in alone && alone.form.artist === 'Estudio de Prueba', 'sin equipo, lo hace el estudio');
  });

  it('pide letras latinas: las demás se perderían en el PDF', () => {
    assert.ok(errorsOf(validBody({ firstName: 'Юлия' })).firstName);
    assert.ok(errorsOf(validBody({ ...yesTo({ alergias: '花粉' }) }))['details.alergias']);
    assert.deepEqual(errorsOf(validBody({ firstName: 'Łucja', lastName: 'Šimková Oğuz', zone: 'Clavícula ✨' })), {});
    assert.equal(toPrintable('Łucja Oğuz l·l «ñ» ✨'), 'Lucja Oguz l·l «ñ» ');
    assert.equal(hasForeignLetters('Ωmega'), true);
  });
});

describe('la salud', () => {
  it('cada «Sí» necesita una explicación', () => {
    const { health } = yesTo({ alergias: '' });
    assert.ok(errorsOf(validBody({ health, details: {} }))['details.alergias']);
    const form = formOf(validBody(yesTo({ alergias: 'Al látex' })));
    assert.deepEqual(form.health.filter((h) => h.yes).map((h) => [h.question.key, h.detail]), [['alergias', 'Al látex']]);
  });

  it('la explicación de un «No» no se guarda y solo vale sí o no', () => {
    assert.equal(formOf(validBody({ details: { alergias: 'Escrito y luego cambiado a No' } })).health[0]?.detail, '');
    assert.ok(errorsOf(validBody({ health: { alergias: 'si', medicacion: false, diabetes: false } }))['health.alergias']);
  });
});

describe('lo que acepta', () => {
  it('leer y tratar los datos de salud son obligatorios; promociones e imágenes, no', () => {
    const errors = errorsOf(validBody({ checks: { marketing: true, images: true } }));
    assert.deepEqual(Object.keys(errors).sort(), ['checks.privacy', 'checks.read']);
    const form = formOf(validBody(accept({ images: true })));
    assert.equal(form.images, true);
    assert.equal(form.marketing, false);
  });

  it('para las promociones hace falta el correo', () => {
    assert.ok(errorsOf(validBody({ email: '', ...accept({ marketing: true }) }))['checks.marketing']);
  });

  it('si el negocio no ofrece promociones ni fotos, no se guardan aunque lleguen', () => {
    const profile = { ...TEST_PROFILE, options: { ...TEST_PROFILE.options, marketing: false, images: false } };
    const form = formOf(validBody(accept({ marketing: true, images: true })), profile);
    assert.deepEqual([form.marketing, form.images], [false, false]);
  });

  it('la dirección solo se guarda si el negocio la pide', () => {
    assert.equal(formOf(validBody({ address: 'Calle Falsa, 3' })).person.address, '');
    const profile = { ...TEST_PROFILE, options: { ...TEST_PROFILE.options, askAddress: true } };
    assert.equal(formOf(validBody({ address: 'Calle Falsa, 3' }), profile).person.address, 'Calle Falsa, 3');
  });
});

describe('quien firma con la persona', () => {
  it('con 16 o 17 años, representante y su firma; con menos de 16, además el escrito de madurez', () => {
    assert.equal(formOf(minorBody(17)).guardian?.reason, 'menor');
    assert.deepEqual(Object.keys(errorsOf(minorBody(15))), ['guardian.maturityCert']);
    assert.equal(formOf(minorBody(15, { maturityCert: true })).guardian?.maturityCert, true);
  });

  it('sin sus datos, un error en cada campo', () => {
    const errors = errorsOf(minorBody(16, {}, { guardian: null, guardianSignature: null }));
    assert.deepEqual(Object.keys(errors).sort(), ['guardian.document', 'guardian.name', 'guardian.relation', 'guardianSignature']);
  });

  it('tiene que ser otra persona, con nombre, apellidos y un parentesco de la lista', () => {
    assert.ok(errorsOf(minorBody(17, { document: fakeDni(12345678) }))['guardian.document'], 'mismo documento');
    assert.ok(errorsOf(minorBody(17, { name: 'Tutora' }))['guardian.name']);
    assert.ok(errorsOf(minorBody(17, { relation: 'Vecina' }))['guardian.relation']);
  });

  it('una persona adulta solo firma acompañada si lo indica', () => {
    assert.equal(formOf({ ...minorBody(17), birthDate: birthIn(-40, 30) }).guardian, null);
    assert.equal(formOf(supportedBody()).guardian?.reason, 'apoyo');
    assert.ok(errorsOf(supportedBody({ relation: 'Madre' }))['guardian.relation'], 'el parentesco de un menor no sirve');
    const profile = { ...TEST_PROFILE, options: { ...TEST_PROFILE.options, supportedAdults: false } };
    assert.equal(formOf(supportedBody(), profile).guardian, null);
  });
});

describe('el idioma', () => {
  it('en catalán, los errores y las opciones van en catalán', () => {
    const errors = errorsOf(validBody({ lang: 'ca', firstName: '' }));
    assert.equal(errors.firstName, 'Escriu el teu nom');
    assert.equal(formOf(validBody({ lang: 'ca' })).fields[0]?.answer, 'Petit');
    assert.ok(errorsOf(minorBody(17, {}, { lang: 'ca' }))['guardian.relation'], '«Madre» no está en la lista catalana');
    assert.equal(formOf(minorBody(17, { relation: 'Mare' }, { lang: 'ca' })).guardian?.relation, 'Mare');
  });

  it('un idioma que el negocio no ofrece cae al suyo', () => {
    const catalan = { ...TEST_PROFILE, languages: ['ca' as const] };
    assert.equal(formOf(validBody({ lang: 'es' }), catalan).lang, 'ca');
    assert.equal(formOf(validBody({ lang: 'fr' })).lang, 'es');
  });
});

describe('la firma', () => {
  it('rechaza las ausentes, mal formadas o de un solo toque', () => {
    assert.equal(signatureProblem(null), 'signature');
    assert.equal(signatureProblem({ w: 500, h: 200, strokes: [[]] }), 'signature');
    assert.equal(signatureProblem({ w: 100, h: 50, strokes: [[[1, 'a']]] }), 'signatureBad');
    assert.equal(signatureProblem({ w: 100, h: 50, strokes: [[[1, Number.NaN]]] }), 'signatureBad');
    assert.equal(signatureProblem({ w: -1, h: 50, strokes: [] }), 'signatureBad');
    assert.equal(signatureProblem({ w: 500, h: 200, strokes: [[[10, 10], [12, 11]]] }), 'signatureShort');
    assert.equal(signatureProblem({ w: 500, h: 200, strokes: Array.from({ length: 201 }, () => [[1, 1]]) }), 'signatureBad', 'demasiados trazos');
    assert.equal(signatureProblem(fakeSignature(3)), null);
  });

  it('solo se guarda el trazo, con un decimal: ni presión ni velocidad', () => {
    const sig = { w: 500, h: 200, pressure: [0.5], strokes: [[[10.123, 10], [300.456, 120]], []] } as unknown as Signature;
    assert.deepEqual(normalizeSignature(sig), { w: 500, h: 200, strokes: [[[10.1, 10], [300.5, 120]]] });
    assert.equal(signatureProblem({ w: 500, h: 200, strokes: [[[10, 10, 0.7], [300, 120, 0.9]]] }), 'signatureBad', 'un tercer valor por punto no se admite');
    assert.match(signatureSvg(fakeSignature(3)), /^<svg [^>]+><path d="M[\d.\- MLQ]+"/);
  });
});
