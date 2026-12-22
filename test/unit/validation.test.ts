import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateConsent } from '../../src/domain/consents.js';
import { normalizeSignature, validateSignature } from '../../src/domain/signature.js';
import { minorBody, testStudio, validBody } from '../helpers.js';

const studio = testStudio();

describe('validación del formulario', () => {
  it('acepta un formulario completo de una persona adulta', () => {
    const v = validateConsent(studio, validBody());
    assert.deepEqual(v.errors, {});
    assert.equal(v.minor, null);
    assert.equal(v.age, 30);
  });

  it('exige los campos obligatorios', () => {
    const v = validateConsent(studio, {});
    for (const key of ['firstName', 'lastName', 'dni', 'phone', 'birthDate', 'service', 'zone', 'artist', 'signature', 'checks.read', 'checks.privacy', 'health.alergias']) {
      assert.ok(v.errors[key], `falta el error de ${key}`);
    }
  });

  it('rechaza un servicio que el estudio no ofrece', () => {
    const v = validateConsent(studio, validBody({ service: 'micropigmentacion' }));
    assert.equal(v.errors.service, 'Elige un servicio');
  });

  it('pide detalles si alguna respuesta de salud es «Sí»', () => {
    const body = validBody();
    (body.health as Record<string, boolean>).alergias = true;
    assert.ok(validateConsent(studio, body).errors.healthNotes);
    assert.equal(validateConsent(studio, { ...body, healthNotes: 'Alergia leve al látex' }).errors.healthNotes, undefined);
  });

  it('no acepta respuestas de salud que no sean sí o no', () => {
    const body = validBody();
    (body.health as Record<string, unknown>).diabetes = 'si';
    assert.ok(validateConsent(studio, body).errors['health.diabetes']);
  });

  it('pide correo a quien acepta promociones', () => {
    const v = validateConsent(studio, validBody({ email: '', checks: { read: true, privacy: true, marketing: true, images: false } }));
    assert.equal(v.errors.email, 'Para recibir promociones necesitamos tu correo');
  });

  it('normaliza el DNI (mayúsculas, sin espacios ni guiones)', () => {
    const v = validateConsent(studio, validBody({ dni: '12345678-z' }));
    assert.equal(v.data.dni, '12345678Z');
  });
});

describe('menores de edad', () => {
  it('con 16 o 17 años pide representante y su firma, pero no certificado de madurez', () => {
    const v = validateConsent(studio, minorBody(17));
    assert.deepEqual(v.errors, {});
    assert.equal(v.minor?.maturityCert, false);
  });

  it('con menos de 16 años exige el certificado de madurez', () => {
    assert.ok(validateConsent(studio, minorBody(15)).errors['minor.maturityCert']);
    assert.deepEqual(validateConsent(studio, minorBody(15, { maturityCert: true })).errors, {});
  });

  it('sin datos del representante da error en cada campo', () => {
    const body = validBody({ birthDate: minorBody(16).birthDate });
    const v = validateConsent(studio, body);
    for (const key of ['minor.tutorName', 'minor.tutorDni', 'minor.relation', 'tutorSignature']) assert.ok(v.errors[key], key);
  });

  it('una persona adulta no necesita representante aunque lo envíe', () => {
    const v = validateConsent(studio, { ...minorBody(16), birthDate: validBody().birthDate });
    assert.deepEqual(v.errors, {});
    assert.equal(v.minor, null);
  });
});

describe('firma', () => {
  it('rechaza firmas ausentes, mal formadas o de un solo toque', () => {
    assert.equal(validateSignature(null), 'Falta la firma');
    assert.equal(validateSignature({ w: 100, h: 50, strokes: [[[1, 'a']]] }), 'Firma no válida');
    assert.match(validateSignature({ w: 500, h: 200, strokes: [[[10, 10], [12, 11]]] }) ?? '', /demasiado corta/);
  });

  it('acepta una firma con trazo suficiente y la redondea a un decimal', () => {
    const sig = { w: 500, h: 200, strokes: [[[10.123, 10], [300.456, 120]], []] as Array<Array<[number, number]>> };
    assert.equal(validateSignature(sig), null);
    assert.deepEqual(normalizeSignature(sig), { w: 500, h: 200, strokes: [[[10.1, 10], [300.5, 120]]] });
  });
});
