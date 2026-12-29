// AF-36 · Sello de tiempo RFC 3161 dentro del PDF, con una autoridad de mentira. Solo datos ficticios.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { Writer } from '../../src/pdf/pdf.js';
import { child, children, der, integer, oid, read, readAt, readOid, readTime, sequence, TAG } from '../../src/stamp/der.js';
import { prepare, stampPdf, verifyStampedPdf } from '../../src/stamp/pdf-stamp.js';
import { HttpTsa, OID, readResponse, verifyToken } from '../../src/stamp/rfc3161.js';
import { pdfText } from '../pdf.js';
import { FakeTsa } from '../tsa.js';
import type { FakeTsaOptions } from '../tsa.js';

const digest = crypto.createHash('sha256').update('documento de prueba').digest();
const authority = (fake: FakeTsa, trust: string[] = []): HttpTsa => new HttpTsa({ url: 'https://sello.example/tsa', trust }, fake.fetch);

describe('ASN.1 DER', () => {
  it('escribe y lee lo mismo', () => {
    const big = crypto.randomBytes(400);
    const node = read(sequence(integer(5), oid('1.2.840.113549.1.9.16.1.4'), der(TAG.octets, big)));
    const [n, id, bytes] = children(node);
    assert.equal(n?.value[0], 5);
    assert.equal(readOid(id!), '1.2.840.113549.1.9.16.1.4');
    assert.deepEqual(bytes?.value, big);
    assert.equal(readOid(read(oid('2.16.840.1.101.3.4.2.1'))), '2.16.840.1.101.3.4.2.1');
    assert.deepEqual(read(integer(Buffer.from([0x80]))).value, Buffer.from([0, 0x80]), 'un entero positivo no puede parecer negativo');
    assert.deepEqual(read(integer(Buffer.from([0, 0, 7]))).value, Buffer.from([7]));
  });

  it('rechaza datos cortados o que no son DER', () => {
    for (const bad of [[], [0x30], [0x30, 5, 1], [0x30, 0x80, 0, 0], [0x30, 0x85, 1, 1, 1, 1, 1], [0x1f, 1, 1]]) assert.throws(() => readAt(Buffer.from(bad)), /ASN\.1/);
    assert.throws(() => child(read(sequence(integer(1))), 0, TAG.oid), /estructura/);
    assert.throws(() => readTime(read(der(TAG.time, Buffer.from('ayer')))), /fecha/);
    assert.equal(readTime(read(der(TAG.time, Buffer.from('20261228120000.5Z')))).toISOString(), '2026-12-28T12:00:00.500Z');
  });
});

describe('la autoridad de sellado', () => {
  it('recibe solo la huella y devuelve un sello que se comprueba', async () => {
    const at = new Date('2026-12-28T10:00:00Z');
    const fake = new FakeTsa({ now: () => at });
    const tsa = new HttpTsa({ url: 'https://sello.example/tsa', user: 'cuenta', password: 'secreta', trust: [fake.trust] }, fake.fetch);
    const token = await tsa.stamp(digest);
    const info = verifyToken(token, digest);
    assert.equal(info.time.toISOString(), at.toISOString());
    assert.equal(info.authority, 'Sellado de prueba (Autoridad Ficticia)');
    assert.equal(info.chain.at(-1), fake.trust);
    const [request] = fake.requests;
    assert.equal(request?.headers['Content-Type'], 'application/timestamp-query');
    assert.equal(request?.headers.Authorization, `Basic ${Buffer.from('cuenta:secreta').toString('base64')}`);
    assert.ok(request!.body.length < 100 && request!.body.includes(digest));
  });

  it('cada petición lleva un número distinto', async () => {
    const fake = new FakeTsa();
    await authority(fake).stamp(digest);
    await authority(fake).stamp(digest);
    assert.notDeepEqual(fake.requests[0]?.body, fake.requests[1]?.body);
  });

  it('no acepta un sello que no cuadre', async () => {
    const cases: Array<[FakeTsaOptions, RegExp]> = [
      [{ break: 'huella' }, /otro documento/], [{ break: 'peticion' }, /no responde a esta petición/], [{ break: 'firma' }, /firma del sello no es válida/],
      [{ break: 'contenido' }, /se ha cambiado/], [{ break: 'certificado' }, /no es el que dice/], [{ expired: true }, /no estaba vigente/],
      [{ usage: '1.3.6.1.5.5.7.3.4' }, /no es para sellar tiempo/], [{ usage: '' }, /no es para sellar tiempo/],
      [{ reject: 'Cuota agotada' }, /rechazado la petición \(código 2: Cuota agotada\)/], [{ status: 503 }, /ha respondido 503/],
    ];
    for (const [options, message] of cases) await assert.rejects(authority(new FakeTsa(options)).stamp(digest), message, JSON.stringify(options));
    await assert.rejects(authority(new FakeTsa(), ['00'.repeat(32)]).stamp(digest), /TSA_TRUST/);
    assert.throws(() => readResponse(Buffer.from('<html>')), /ASN\.1|no se entiende/);
    assert.throws(() => verifyToken(sequence(oid(OID.sha256)), digest), /CMS/);
  });
});

describe('el sello dentro del PDF', () => {
  const fake = new FakeTsa({ now: () => new Date('2026-12-28T10:00:00Z') });
  let pdf: Buffer;
  let sealed: Buffer;
  const make = async (text = 'Contenido de prueba'): Promise<Buffer> => {
    const w = await Writer.create({ title: 'Prueba', author: 'Estudio de Prueba', lang: 'es', date: new Date('2026-12-28T09:00:00Z'), keywords: ['cs_prueba'], accent: '#224466' });
    return w.text(text).finish('Pie', (n: number, total: number) => `Página ${n} de ${total}`);
  };
  before(async () => {
    pdf = await make();
    sealed = await stampPdf(pdf, authority(fake, [fake.trust]));
  });

  it('se añade sin tocar un solo byte de lo firmado y el PDF se sigue abriendo', async () => {
    assert.deepEqual(sealed.subarray(0, pdf.length), pdf);
    const check = verifyStampedPdf(sealed, pdf);
    assert.ok(check.ok, JSON.stringify(check));
    assert.equal(check.time, '2026-12-28T10:00:00.000Z');
    const doc = await PDFDocument.load(sealed);
    assert.equal(doc.getPageCount(), 1);
    assert.equal(doc.getForm().getFields().length, 1);
    assert.match(await pdfText(sealed), /Contenido de prueba/);
  });

  it('el sello cubre todo el fichero menos su propio hueco', () => {
    const m = /\/ByteRange \[0 (\d+) (\d+) (\d+)\]/.exec(sealed.toString('latin1'));
    assert.ok(m);
    assert.equal(Number(m[2]) + Number(m[3]), sealed.length);
    assert.equal(sealed.toString('latin1', Number(m[1]), Number(m[1]) + 1), '<');
  });

  it('cualquier cambio se nota, en lo firmado o en lo añadido', () => {
    for (const at of [200, pdf.length - 5, pdf.length + 40, sealed.length - 8]) {
      const bad = Buffer.from(sealed);
      bad[at]! ^= 1;
      assert.equal(verifyStampedPdf(bad).ok, false, `byte ${at}`);
    }
    assert.equal(verifyStampedPdf(Buffer.concat([sealed, Buffer.from('\nalgo más')])).ok, false, 'añadir detrás');
  });

  it('no vale el sello de otro documento ni un PDF sin sello', async () => {
    const other = await make('Otro contenido');
    assert.match(JSON.stringify(verifyStampedPdf(sealed, other)), /no es el que se firmó/);
    assert.match(JSON.stringify(verifyStampedPdf(pdf)), /no lleva sello/);
    assert.throws(() => prepare(sealed), /ya tiene un campo de firma/);
    assert.throws(() => prepare(Buffer.from('%PDF-1.7 a medias')), /El PDF no tiene/);
  });

  it('si el sello no cabe en el hueco, se hace más grande y se pide otro', async () => {
    const before = fake.requests.length;
    const small = await stampPdf(pdf, authority(fake), 600);
    assert.equal(fake.requests.length, before + 2);
    assert.ok(verifyStampedPdf(small, pdf).ok);
  });

  describe('comprobado con OpenSSL, sin esta aplicación', { skip: hasOpenssl() ? false : 'no hay openssl' }, () => {
    let dir = '';
    before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sello-')); });
    after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('«openssl ts -verify» da por bueno el sello', () => {
      const check = verifyStampedPdf(sealed, pdf);
      assert.ok(check.ok);
      const m = /\/ByteRange \[0 (\d+) (\d+) (\d+)\]/.exec(sealed.toString('latin1'))!;
      const covered = Buffer.concat([sealed.subarray(0, Number(m[1])), sealed.subarray(Number(m[2]))]);
      fs.writeFileSync(path.join(dir, 'sello.tst'), check.token);
      fs.writeFileSync(path.join(dir, 'raiz.pem'), fake.rootPem);
      fs.writeFileSync(path.join(dir, 'datos.bin'), covered);
      const out = execFileSync('openssl', ['ts', '-verify', '-data', 'datos.bin', '-in', 'sello.tst', '-token_in', '-CAfile', 'raiz.pem'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
      assert.match(out, /Verification: OK/);
    });
  });
});

function hasOpenssl(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
