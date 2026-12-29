// AF-30 · La firma de las peticiones a S3, contra los ejemplos publicados por AWS
// (documentación «Authenticating Requests: Using the Authorization Header», con sus claves de ejemplo).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { it } from 'node:test';
import { signRequest } from '../../src/ops/s3.js';

const cfg = { region: 'us-east-1', accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const at = new Date('2013-05-24T00:00:00Z');
const EMPTY = crypto.createHash('sha256').update('').digest('hex');
const signature = (method: string, path: string, payload: string, extra: Record<string, string> = {}): string | undefined =>
  /Signature=(\w+)$/.exec(signRequest(cfg, method, new URL(`https://examplebucket.s3.amazonaws.com${path}`), payload, at, extra).authorization ?? '')?.[1];

it('coincide con los ejemplos oficiales: leer, listar y subir', () => {
  assert.equal(signature('GET', '/test.txt', EMPTY, { range: 'bytes=0-9' }), 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(signature('GET', '/?lifecycle=', EMPTY), 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
  assert.equal(signature('GET', '/?max-keys=2&prefix=J', EMPTY), '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  const body = crypto.createHash('sha256').update('Welcome to Amazon S3.').digest('hex');
  assert.equal(signature('PUT', '/test%24file.text', body, { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' }),
    '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
});
