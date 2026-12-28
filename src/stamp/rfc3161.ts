// Sellos de tiempo RFC 3161: pedirlos a una autoridad y comprobarlos (AF-36).
// La autoridad solo recibe la huella SHA-256 del documento, nunca el documento ni ningún dato personal.
import crypto from 'node:crypto';
import { child, children, der, integer, nullValue, oid, read, readOid, readTime, sequence, TAG } from './der.js';
import type { Node } from './der.js';

export const OID = {
  sha256: '2.16.840.1.101.3.4.2.1',
  signedData: '1.2.840.113549.1.7.2',
  tstInfo: '1.2.840.113549.1.9.16.1.4',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificate: '1.2.840.113549.1.9.16.2.12',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  rsaPss: '1.2.840.113549.1.1.10',
} as const;

const DIGESTS: Record<string, string> = { [OID.sha256]: 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512' };
/** Algoritmos de firma que llevan la huella en el nombre. */
const SIGNATURE_DIGESTS: Record<string, string> = {
  '1.2.840.113549.1.1.11': 'sha256', '1.2.840.113549.1.1.12': 'sha384', '1.2.840.113549.1.1.13': 'sha512',
  '1.2.840.10045.4.3.2': 'sha256', '1.2.840.10045.4.3.3': 'sha384', '1.2.840.10045.4.3.4': 'sha512',
};

export interface TimestampInfo {
  time: Date;
  /** Nombre del certificado que sella y de quien lo emite. */
  authority: string;
  serial: string;
  policy: string;
  /** SHA-256 de los certificados de la cadena que vienen en el sello, desde el que firma. */
  chain: string[];
}

/** Petición (TimeStampReq) para una huella SHA-256. */
export function buildRequest(digest: Buffer, nonce: Buffer): Buffer {
  return sequence(
    integer(1),
    sequence(sequence(oid(OID.sha256), nullValue()), der(TAG.octets, digest)),
    integer(nonce),
    der(TAG.boolean, Buffer.from([0xff])), // que incluya sus certificados
  );
}

/** Sello (TimeStampToken) de una respuesta. Lanza con el motivo si la autoridad lo ha rechazado. */
export function readResponse(response: Buffer): Buffer {
  const [status, token] = children(read(response));
  if (!status) throw new Error('La respuesta de la autoridad de sellado no se entiende');
  const [code, text] = children(status);
  const n = code?.value.at(-1);
  // 0: concedido; 1: concedido con cambios.
  if (n !== 0 && n !== 1) throw new Error(`La autoridad ha rechazado la petición (código ${n ?? '?'}${text?.tag === TAG.sequence ? `: ${child(text, 0).value.toString('utf8').slice(0, 120)}` : ''})`);
  if (!token) throw new Error('La respuesta de la autoridad no trae el sello');
  return Buffer.from(token.raw);
}

interface Parsed {
  content: Buffer;
  info: Node[];
  certificates: crypto.X509Certificate[];
  signer: Node[];
}

function parseToken(token: Buffer): Parsed {
  const contentInfo = read(token);
  if (readOid(child(contentInfo, 0)) !== OID.signedData) throw new Error('El sello no es un CMS firmado');
  const signed = children(child(child(contentInfo, 1), 0, TAG.sequence));
  const encap = signed.find((n, i) => i >= 2 && n.tag === TAG.sequence);
  if (!encap || readOid(child(encap, 0)) !== OID.tstInfo) throw new Error('El sello no contiene información de tiempo');
  const content = child(child(encap, 1), 0, TAG.octets).value;
  const certs = signed.find((n) => n.tag === 0xa0);
  const signers = signed.at(-1);
  if (signers?.tag !== TAG.set) throw new Error('El sello no está firmado');
  return {
    content, info: children(read(content)),
    certificates: certs ? children(certs).filter((c) => c.tag === TAG.sequence).map((c) => new crypto.X509Certificate(c.raw)) : [],
    signer: children(child(signers, 0, TAG.sequence)),
  };
}

const hexSerial = (n: Node): string => n.value.toString('hex').replace(/^0+/, '') || '0';

function certificateName(cert: crypto.X509Certificate): string {
  const get = (dn: string, k: string): string => new RegExp(`^${k}=(.+)$`, 'm').exec(dn)?.[1]?.trim() ?? '';
  const name = get(cert.subject, 'CN') || get(cert.subject, 'O');
  const org = get(cert.subject, 'O') || get(cert.issuer, 'O');
  return org && !name.includes(org) ? `${name} (${org})` : name;
}

/** El certificado que firma y los que lo avalan, hasta donde lleguen los que vienen en el sello. */
function chainOf(cert: crypto.X509Certificate, all: crypto.X509Certificate[]): crypto.X509Certificate[] {
  const chain = [cert];
  for (let i = 0; i < 6; i++) {
    const last = chain.at(-1) as crypto.X509Certificate;
    const issuer = all.find((c) => !chain.includes(c) && last.checkIssued(c) && last.verify(c.publicKey));
    if (!issuer) break;
    chain.push(issuer);
  }
  return chain;
}

/**
 * Comprueba un sello: que sea de esa huella, que la firma sea buena y que el certificado sea de sellado de tiempo
 * y estuviera vigente. Si se dan huellas de certificados de confianza, uno de la cadena tiene que ser de esos.
 */
export function verifyToken(token: Buffer, digest: Buffer, opts: { nonce?: Buffer; trust?: readonly string[] } = {}): TimestampInfo {
  const { content, info, certificates, signer } = parseToken(token);
  const [, policy, imprint, serial, time] = info;
  if (!policy || !imprint || !serial || !time) throw new Error('El sello está incompleto');
  if (readOid(child(child(imprint, 0), 0)) !== OID.sha256 || !child(imprint, 1, TAG.octets).value.equals(digest)) throw new Error('El sello es de otro documento');
  if (opts.nonce) {
    const nonce = info.slice(5).find((n) => n.tag === TAG.integer);
    if (!nonce || hexSerial(nonce) !== (opts.nonce.toString('hex').replace(/^0+/, '') || '0')) throw new Error('El sello no responde a esta petición');
  }

  // SignerInfo: versión, quién, huella, [0] atributos firmados, algoritmo, firma.
  const [, sid, digestAlg, attrs, sigAlg, signature] = signer;
  if (!sid || !digestAlg || attrs?.tag !== 0xa0 || !sigAlg || signature?.tag !== TAG.octets) throw new Error('La firma del sello no se entiende');
  const hash = DIGESTS[readOid(child(digestAlg, 0))];
  if (!hash) throw new Error('El sello usa una huella no admitida');
  const attribute = (id: string): Node | undefined => children(attrs).filter((a) => readOid(child(a, 0)) === id).map((a) => child(child(a, 1, TAG.set), 0))[0];
  const type = attribute(OID.contentType);
  if (!type || readOid(type) !== OID.tstInfo) throw new Error('La firma del sello no es de un sello de tiempo');
  if (!attribute(OID.messageDigest)?.value.equals(crypto.createHash(hash).update(content).digest())) throw new Error('El contenido del sello se ha cambiado');

  // Quién firma: por emisor y número de serie, o por identificador de clave.
  const cert = sid.tag === TAG.sequence
    ? certificates.find((c) => c.serialNumber.replace(/^0+/, '').toLowerCase() === hexSerial(child(sid, 1)))
    : certificates.find((c) => c.raw.includes(sid.value));
  if (!cert) throw new Error('El sello no trae el certificado de quien lo firma');
  const certHash = attribute(OID.signingCertificateV2) ?? attribute(OID.signingCertificate);
  const hashes = ['sha256', 'sha1', 'sha384', 'sha512'].map((h) => crypto.createHash(h).update(cert.raw).digest());
  if (certHash && !hashes.some((h) => certHash.raw.includes(h))) throw new Error('El certificado del sello no es el que dice');

  const algorithm = readOid(child(sigAlg, 0));
  const data = Buffer.from(attrs.raw);
  data[0] = TAG.set; // se firma como SET, aunque viaje con la etiqueta [0]
  const key = algorithm === OID.rsaPss
    ? { key: cert.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_AUTO }
    : cert.publicKey;
  if (!crypto.verify(SIGNATURE_DIGESTS[algorithm] ?? hash, data, key, signature.value)) throw new Error('La firma del sello no es válida');

  const at = readTime(time);
  if (!cert.keyUsage?.includes(OID.timeStamping)) throw new Error('El certificado del sello no es para sellar tiempo');
  if (at < new Date(cert.validFrom) || at > new Date(cert.validTo)) throw new Error('El certificado del sello no estaba vigente');
  const chain = chainOf(cert, certificates).map((c) => c.fingerprint256.replaceAll(':', '').toLowerCase());
  if (opts.trust?.length && !chain.some((f) => opts.trust?.includes(f))) throw new Error('El sello no es de la autoridad configurada (TSA_TRUST)');
  return { time: at, authority: certificateName(cert), serial: hexSerial(serial), policy: readOid(policy), chain };
}

export interface TimestampAuthority {
  /** Sello de una huella SHA-256, ya comprobado. */
  stamp(digest: Buffer): Promise<Buffer>;
}

export interface TsaOptions {
  url: string;
  user?: string;
  password?: string;
  /** Huellas SHA-256 (hexadecimal) de certificados de la autoridad. */
  trust?: readonly string[];
  timeoutMs?: number;
}

export class HttpTsa implements TimestampAuthority {
  constructor(private readonly o: TsaOptions, private readonly fetchFn: typeof fetch = fetch) {}

  async stamp(digest: Buffer): Promise<Buffer> {
    const nonce = crypto.randomBytes(16);
    const res = await this.fetchFn(this.o.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/timestamp-query', Accept: 'application/timestamp-reply',
        ...(this.o.user ? { Authorization: `Basic ${Buffer.from(`${this.o.user}:${this.o.password ?? ''}`).toString('base64')}` } : {}),
      },
      body: new Uint8Array(buildRequest(digest, nonce)),
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 20000),
    });
    if (!res.ok) throw new Error(`La autoridad de sellado ha respondido ${res.status}`);
    const token = readResponse(Buffer.from(await res.arrayBuffer()));
    verifyToken(token, digest, { nonce, ...(this.o.trust ? { trust: this.o.trust } : {}) });
    return token;
  }
}
