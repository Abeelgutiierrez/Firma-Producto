// Autoridad de sellado de tiempo de mentira (RFC 3161), con su certificado raíz y el de sellar. Todo se crea al vuelo:
// no hay claves en el repositorio. Los sellos que hace los da por buenos también «openssl ts -verify».
import crypto from 'node:crypto';
import { child, children, der, integer, nullValue, oid, read, sequence, TAG } from '../src/stamp/der.js';
import { OID } from '../src/stamp/rfc3161.js';

const ECDSA_SHA256 = '1.2.840.10045.4.3.2';
const DAY = 86400000;
const set = (...items: Buffer[]): Buffer => der(TAG.set, ...items.sort(Buffer.compare));
const time = (d: Date): Buffer => der(TAG.time, Buffer.from(d.toISOString().replace(/[-:T]|\.\d+/g, '')));
const name = (cn: string): Buffer => sequence(set(sequence(oid('2.5.4.10'), der(TAG.utf8, Buffer.from('Autoridad Ficticia')))), set(sequence(oid('2.5.4.3'), der(TAG.utf8, Buffer.from(cn)))));

interface Certificate {
  der: Buffer;
  subject: Buffer;
  serial: Buffer;
  key: crypto.KeyObject;
}

function certificate(cn: string, issuer: Certificate | null, o: { from: Date; to: Date; usage?: string }): Certificate {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const serial = integer(crypto.randomBytes(8));
  const subject = name(cn);
  const extension = (id: string, value: Buffer): Buffer => sequence(oid(id), der(TAG.boolean, Buffer.from([0xff])), der(TAG.octets, value));
  const extensions = issuer
    ? [extension('2.5.29.15', der(TAG.bitString, Buffer.from([7, 0x80]))), ...(o.usage ? [extension('2.5.29.37', sequence(oid(o.usage)))] : [])]
    : [extension('2.5.29.19', sequence(der(TAG.boolean, Buffer.from([0xff])))), extension('2.5.29.15', der(TAG.bitString, Buffer.from([2, 0x04])))];
  const body = sequence(
    der(0xa0, integer(2)), serial, sequence(oid(ECDSA_SHA256)), issuer?.subject ?? subject, sequence(time(o.from), time(o.to)), subject,
    publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, sequence(...extensions)),
  );
  const signature = crypto.sign('sha256', body, issuer?.key ?? privateKey);
  return { der: sequence(body, sequence(oid(ECDSA_SHA256)), der(TAG.bitString, Buffer.from([0]), signature)), subject, serial, key: privateKey };
}

export interface FakeTsaOptions {
  /** Hora que certifica. Por defecto, la de ahora. */
  now?: () => Date;
  /** Uso del certificado. '' para que no lleve ninguno. */
  usage?: string;
  /** El certificado de sellar caducó ayer. */
  expired?: boolean;
  /** Lo que se estropea a propósito en cada sello. */
  break?: 'huella' | 'peticion' | 'firma' | 'contenido' | 'certificado';
  /** Código HTTP, si no es 200. */
  status?: number;
  /** Rechaza la petición con este motivo. */
  reject?: string;
}

export class FakeTsa {
  /** Lo que ha recibido, para comprobar que solo le llega una huella. */
  readonly requests: Array<{ url: string; headers: Record<string, string>; body: Buffer }> = [];
  options: FakeTsaOptions;
  private readonly root: Certificate;
  private readonly signer: Certificate;

  constructor(options: FakeTsaOptions = {}) {
    this.options = options;
    const now = Date.now();
    this.root = certificate('Raíz de prueba', null, { from: new Date(now - 4000 * DAY), to: new Date(now + 4000 * DAY) });
    this.signer = certificate('Sellado de prueba', this.root, {
      from: new Date(now - 2000 * DAY), to: new Date(options.expired ? now - DAY : now + 2000 * DAY), usage: options.usage ?? OID.timeStamping,
    });
  }

  /** Huella del certificado raíz, para TSA_TRUST. */
  get trust(): string {
    return crypto.createHash('sha256').update(this.root.der).digest('hex');
  }

  get rootPem(): string {
    return new crypto.X509Certificate(this.root.der).toString();
  }

  /** Lo que respondería por HTTP. */
  readonly fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = Buffer.from(init?.body as Uint8Array);
    this.requests.push({ url: String(url), headers: init?.headers as Record<string, string>, body });
    if (this.options.status) return new Response('fuera de servicio', { status: this.options.status });
    if (this.options.reject) return new Response(new Uint8Array(sequence(sequence(integer(2), sequence(der(TAG.utf8, Buffer.from(this.options.reject)))))));
    const parts = children(read(body));
    const digest = child(parts[1]!, 1, TAG.octets).value;
    return new Response(new Uint8Array(sequence(sequence(integer(0)), this.token(digest, parts[2]!.value))));
  }) as typeof fetch;

  token(digest: Buffer, nonce: Buffer): Buffer {
    const broken = this.options.break;
    const sha = sequence(oid(OID.sha256), nullValue());
    const imprint = broken === 'huella' ? crypto.randomBytes(32) : digest;
    const info = sequence(
      integer(1), oid('1.3.6.1.4.1.99999.1'), sequence(sha, der(TAG.octets, imprint)), integer(crypto.randomBytes(8)), time(this.options.now?.() ?? new Date()),
      integer(broken === 'peticion' ? crypto.randomBytes(16) : nonce),
    );
    const attribute = (id: string, value: Buffer): Buffer => sequence(oid(id), set(value));
    const certHash = broken === 'certificado' ? crypto.randomBytes(32) : crypto.createHash('sha256').update(this.signer.der).digest();
    const attributes = [
      attribute(OID.contentType, oid(OID.tstInfo)),
      attribute(OID.messageDigest, der(TAG.octets, crypto.createHash('sha256').update(info).digest())),
      attribute(OID.signingCertificateV2, sequence(sequence(sequence(der(TAG.octets, certHash))))),
    ].sort(Buffer.compare);
    const signature = crypto.sign('sha256', der(TAG.set, ...attributes), this.signer.key);
    if (broken === 'firma') signature[signature.length - 1]! ^= 1;
    const content = Buffer.from(info);
    if (broken === 'contenido') content[12]! ^= 1; // dentro del identificador de la política
    return sequence(oid(OID.signedData), der(0xa0, sequence(
      integer(3), set(sha), sequence(oid(OID.tstInfo), der(0xa0, der(TAG.octets, content))), der(0xa0, this.signer.der, this.root.der),
      set(sequence(
        integer(1), sequence(this.root.subject, this.signer.serial), sha, der(0xa0, ...attributes), sequence(oid(ECDSA_SHA256)), der(TAG.octets, signature),
      )),
    )));
  }
}
