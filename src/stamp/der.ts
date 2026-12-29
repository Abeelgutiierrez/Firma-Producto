// Lo mínimo de ASN.1 DER para pedir y leer sellos de tiempo (RFC 3161 y CMS). Sin dependencias.

export interface Node {
  tag: number;
  /** Contenido, sin cabecera. */
  value: Buffer;
  /** Con su cabecera. */
  raw: Buffer;
}

export const TAG = { boolean: 0x01, integer: 0x02, bitString: 0x03, octets: 0x04, null: 0x05, oid: 0x06, utf8: 0x0c, printable: 0x13, utcTime: 0x17, time: 0x18, sequence: 0x30, set: 0x31 } as const;

/** Lee el elemento que empieza en offset. Lanza si está cortado o usa una codificación que no es DER. */
export function readAt(buf: Buffer, offset = 0): { node: Node; next: number } {
  const tag = buf[offset];
  let len = buf[offset + 1];
  if (tag === undefined || len === undefined) throw new Error('ASN.1: datos cortados');
  if ((tag & 0x1f) === 0x1f) throw new Error('ASN.1: etiqueta no admitida');
  let start = offset + 2;
  if (len === 0x80) throw new Error('ASN.1: longitud indefinida');
  if (len > 0x80) {
    const n = len & 0x7f;
    if (n > 4 || start + n > buf.length) throw new Error('ASN.1: longitud no válida');
    len = buf.readUIntBE(start, n);
    start += n;
  }
  const end = start + len;
  if (end > buf.length) throw new Error('ASN.1: datos cortados');
  return { node: { tag, value: buf.subarray(start, end), raw: buf.subarray(offset, end) }, next: end };
}

export const read = (buf: Buffer): Node => readAt(buf).node;

export function children(node: Node): Node[] {
  const out: Node[] = [];
  for (let at = 0; at < node.value.length;) {
    const { node: child, next } = readAt(node.value, at);
    out.push(child);
    at = next;
  }
  return out;
}

/** El hijo i; lanza si falta o no es del tipo esperado. */
export function child(node: Node, i: number, tag?: number): Node {
  const c = children(node)[i];
  if (!c || (tag !== undefined && c.tag !== tag)) throw new Error('ASN.1: estructura inesperada');
  return c;
}

export function readOid(node: Node): string {
  if (node.tag !== TAG.oid) throw new Error('ASN.1: se esperaba un OID');
  const parts: number[] = [];
  let n = 0;
  for (const b of node.value) {
    n = n * 128 + (b & 0x7f);
    if (b & 0x80) continue;
    if (parts.length) parts.push(n);
    else parts.push(Math.min(Math.floor(n / 40), 2), n - Math.min(Math.floor(n / 40), 2) * 40);
    n = 0;
  }
  return parts.join('.');
}

/** GeneralizedTime «AAAAMMDDhhmmss[.fff]Z». */
export function readTime(node: Node): Date {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\.(\d{1,9}))?Z$/.exec(node.value.toString('latin1'));
  if (node.tag !== TAG.time || !m) throw new Error('ASN.1: fecha no válida');
  return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${(m[7] ?? '').padEnd(3, '0').slice(0, 3)}Z`);
}

export function der(tag: number, ...content: Buffer[]): Buffer {
  const value = Buffer.concat(content);
  if (value.length < 0x80) return Buffer.concat([Buffer.from([tag, value.length]), value]);
  const hex = value.length.toString(16);
  const len = Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex');
  return Buffer.concat([Buffer.from([tag, 0x80 | len.length]), len, value]);
}

export const sequence = (...items: Buffer[]): Buffer => der(TAG.sequence, ...items);
export const nullValue = (): Buffer => der(TAG.null);

export function oid(text: string): Buffer {
  const [a = 0, b = 0, ...rest] = text.split('.').map(Number);
  const bytes: number[] = [];
  for (let n of [a * 40 + b, ...rest]) {
    const group = [n & 0x7f];
    while ((n = Math.floor(n / 128)) > 0) group.unshift((n & 0x7f) | 0x80);
    bytes.push(...group);
  }
  return der(TAG.oid, Buffer.from(bytes));
}

/** Entero positivo a partir de sus bytes. */
export function integer(value: Buffer | number): Buffer {
  let b = typeof value === 'number' ? Buffer.from([value]) : value;
  while (b.length > 1 && b[0] === 0 && ((b[1] ?? 0) & 0x80) === 0) b = b.subarray(1);
  return der(TAG.integer, ((b[0] ?? 0) & 0x80) !== 0 ? Buffer.concat([Buffer.from([0]), b]) : b);
}
