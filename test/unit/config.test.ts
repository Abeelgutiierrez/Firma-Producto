// AF-31, AF-42 · Configuración: qué se avisa al arrancar en producción y qué no se deja pasar.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readConfig } from '../../src/config.js';
import { configWarnings } from '../../src/server.js';

const FULL = {
  NODE_ENV: 'production', PUBLIC_URL: 'https://firma.example/', TSA_URL: 'https://sello.example', RETENTION: 'consentimientos=60',
  OPERATOR_NAME: 'Empresa Ficticia, S.L.', OPERATOR_NIF: 'B00000000', OPERATOR_EMAIL: 'hola@empresa.example', DATA_DIR: 'data',
  BACKUP_KEYS: 'c1:x', BACKUP_S3_ENDPOINT: 'https://s3.example', BACKUP_S3_REGION: 'eu-1', BACKUP_S3_BUCKET: 'copias', BACKUP_S3_ACCESS_KEY: 'x', BACKUP_S3_SECRET_KEY: 'x',
};
const LIVE = { mail: true, alerts: true, draft: null as string | null };
const OFF = { mail: false, alerts: false, draft: 'Los textos son un borrador.' };
const warnings = (env: NodeJS.ProcessEnv, live = LIVE): string => configWarnings(readConfig(env), live).join('\n');

describe('avisos al arrancar', () => {
  it('con todo puesto no hay ninguno', () => assert.equal(warnings(FULL), ''));

  it('en producción se dice qué falta y qué consecuencia tiene', () => {
    const bare = warnings({ NODE_ENV: 'production' }, OFF);
    for (const name of ['borrador', 'PUBLIC_URL', 'BREVO_API_KEY', 'ALERT_EMAIL', 'TSA_URL', 'BACKUP_KEYS', 'RETENTION', 'OPERATOR_NAME']) assert.ok(bare.includes(name), name);
    assert.match(warnings({ ...FULL, OPERATOR_NIF: '' }), /OPERATOR_NIF/);
    const local = Object.fromEntries(Object.entries(FULL).filter(([k]) => !k.startsWith('BACKUP_S3')));
    assert.match(warnings(local), /fuera de este servidor/, 'una copia en el mismo servidor no protege de perderlo');
  });

  it('en desarrollo y en la demo no molestan', () => {
    assert.equal(warnings({}, OFF), '');
    assert.equal(warnings({ NODE_ENV: 'production', DEMO_DATA: 'true' }, OFF), '');
  });
});

describe('valores de entorno', () => {
  it('los que faltan toman un valor prudente', () => {
    const c = readConfig({});
    assert.equal(c.demo, false);
    assert.equal(c.production, false);
    assert.equal(c.trustProxy, false, 'sin proxy delante no se cree la IP que diga el cliente');
    assert.equal(readConfig({ NODE_ENV: 'production' }).trustProxy, true);
    assert.equal(c.tsa.intervalSeconds, 15);
    assert.equal(readConfig({ PUBLIC_URL: 'https://firma.example/' }).publicUrl, 'https://firma.example');
  });

  it('una huella de la autoridad de sellado mal escrita no deja arrancar', () => {
    const print = 'AB'.repeat(32);
    assert.deepEqual(readConfig({ TSA_TRUST: ` ${print.replace(/(..)(?=.)/g, '$1:')} , ` }).tsa.trust, [print.toLowerCase()]);
    assert.throws(() => readConfig({ TSA_TRUST: 'abc' }), /64 cifras/);
  });

  it('un plazo de conservación mal escrito tampoco', () => {
    assert.throws(() => readConfig({ RETENTION: 'consentimientos=pocos' }));
    assert.throws(() => readConfig({ RETENTION: 'inventado=3' }));
  });
});
