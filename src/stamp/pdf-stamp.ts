// Sello de tiempo dentro del PDF (AF-36): un DocTimeStamp (ETSI EN 319 142-1, SubFilter ETSI.RFC3161) añadido como
// actualización incremental. El fichero firmado no se toca: el sellado empieza exactamente por los mismos bytes.
// Solo sirve para los PDF que genera esta aplicación, que tienen una estructura conocida.
import crypto from 'node:crypto';
import { verifyToken } from './rfc3161.js';
import type { TimestampAuthority } from './rfc3161.js';

/** Hueco para el sello. Uno normal, con sus certificados, ocupa entre 3 y 9 KB. */
const RESERVE = 14000;
const PLACEHOLDER = '/ByteRange [0 0000000000 0000000000 0000000000]';

interface Prepared {
  file: Buffer;
  /** Posición de «<» y de lo que sigue a «>» en el hueco del sello. */
  from: number;
  to: number;
}

function objectBody(pdf: string, n: number): string {
  const m = new RegExp(`(?:^|\\n)${n} 0 obj\\s*<<([\\s\\S]*?)>>\\s*endobj`).exec(pdf);
  if (!m?.[1]) throw new Error(`El PDF no tiene el objeto ${n}`);
  return m[1].trim();
}

const num = (m: RegExpExecArray | null, what: string): number => {
  if (!m?.[1]) throw new Error(`El PDF no tiene ${what}`);
  return Number(m[1]);
};

/** Añade el campo de firma y un hueco vacío para el sello. */
export function prepare(pdf: Buffer, reserve = RESERVE): Prepared {
  const text = pdf.toString('latin1');
  if (text.includes('/AcroForm')) throw new Error('El PDF ya tiene un campo de firma');
  const trailer = text.slice(text.lastIndexOf('trailer'));
  const size = num(/\/Size (\d+)/.exec(trailer), 'tamaño');
  const root = num(/\/Root (\d+) 0 R/.exec(trailer), 'catálogo');
  const info = num(/\/Info (\d+) 0 R/.exec(trailer), 'información');
  const id = /\/ID \[[^\]]*\]/.exec(trailer)?.[0] ?? '';
  const prev = num(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text), 'índice');
  const catalog = objectBody(text, root);
  const pages = objectBody(text, num(/\/Pages (\d+) 0 R/.exec(catalog), 'páginas'));
  const pageNo = num(/\/Kids \[\s*(\d+) 0 R/.exec(pages), 'primera página');
  const page = objectBody(text, pageNo);
  if (!/\/Annots \[\s*\]/.test(page)) throw new Error('La primera página no tiene la estructura esperada');

  const sig = size;
  const field = size + 1;
  const objects = new Map<number, string>([
    [root, `<<\n${catalog}\n/AcroForm <<\n/Fields [ ${field} 0 R ]\n/SigFlags 3\n>>\n/Extensions <<\n/ESIC <<\n/BaseVersion /1.7\n/ExtensionLevel 5\n>>\n>>\n>>`],
    [pageNo, `<<\n${page.replace(/\/Annots \[\s*\]/, `/Annots [ ${field} 0 R ]`)}\n>>`],
    [sig, `<<\n/Type /DocTimeStamp\n/Filter /Adobe.PPKLite\n/SubFilter /ETSI.RFC3161\n${PLACEHOLDER}\n/Contents <${'0'.repeat(reserve * 2)}>\n>>`],
    [field, `<<\n/Type /Annot\n/Subtype /Widget\n/FT /Sig\n/T (Sello de tiempo)\n/V ${sig} 0 R\n/F 132\n/Rect [ 0 0 0 0 ]\n/P ${pageNo} 0 R\n>>`],
  ]);

  let out = text.endsWith('\n') ? '' : '\n';
  const offsets = new Map<number, number>();
  for (const [n, body] of objects) {
    offsets.set(n, pdf.length + out.length);
    out += `${n} 0 obj\n${body}\nendobj\n\n`;
  }
  const xref = pdf.length + out.length;
  out += 'xref\n';
  for (const n of [...offsets.keys()].sort((a, b) => a - b)) out += `${n} 1\n${String(offsets.get(n)).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<<\n/Size ${size + 2}\n/Root ${root} 0 R\n/Info ${info} 0 R\n${id}\n/Prev ${prev}\n>>\nstartxref\n${xref}\n%%EOF\n`;

  const start = pdf.length + out.indexOf('/Contents <') + '/Contents '.length;
  const end = start + reserve * 2 + 2;
  const total = pdf.length + out.length;
  const pad = (n: number): string => String(n).padStart(10, '0');
  out = out.replace(PLACEHOLDER, `/ByteRange [0 ${pad(start)} ${pad(end)} ${pad(total - end)}]`);
  return { file: Buffer.concat([pdf, Buffer.from(out, 'latin1')]), from: start, to: end };
}

const digestAround = (file: Buffer, from: number, to: number): Buffer => crypto.createHash('sha256').update(file.subarray(0, from)).update(file.subarray(to)).digest();

/** El PDF con su sello. */
export async function stampPdf(pdf: Buffer, tsa: TimestampAuthority, reserve = RESERVE): Promise<Buffer> {
  const { file, from, to } = prepare(pdf, reserve);
  const token = await tsa.stamp(digestAround(file, from, to));
  if (token.length > reserve) return stampPdf(pdf, tsa, token.length + 2000);
  file.write(token.toString('hex'), from + 1, 'latin1');
  return file;
}

export type StampCheck = { ok: true; time: string; authority: string; policy: string; chain: string[]; token: Buffer } | { ok: false; reason: string };

/** Comprueba el sello de un PDF y, si se da el original, que el sellado sea ese mismo documento. */
export function verifyStampedPdf(file: Buffer, original?: Buffer): StampCheck {
  try {
    if (original && !file.subarray(0, original.length).equals(original)) return { ok: false, reason: 'El PDF sellado no es el que se firmó.' };
    const text = file.toString('latin1');
    const at = text.lastIndexOf('/SubFilter /ETSI.RFC3161');
    const range = at < 0 ? null : /\/ByteRange \[0 (\d+) (\d+) (\d+)\]/.exec(text.slice(at, at + 200));
    if (!range) return { ok: false, reason: 'El PDF no lleva sello de tiempo.' };
    const [from, to, rest] = range.slice(1).map(Number) as [number, number, number];
    if (text[from] !== '<' || text[to - 1] !== '>' || to + rest !== file.length) return { ok: false, reason: 'El sello no cubre todo el documento.' };
    const hex = Buffer.from(text.slice(from + 1, to - 1), 'hex');
    const len = (hex[1] ?? 0) & 0x80 ? 2 + ((hex[1] ?? 0) & 0x7f) + hex.readUIntBE(2, (hex[1] ?? 0) & 0x7f) : 2 + (hex[1] ?? 0);
    const token = hex.subarray(0, len);
    const info = verifyToken(token, digestAround(file, from, to));
    return { ok: true, time: info.time.toISOString(), authority: info.authority, policy: info.policy, chain: info.chain, token };
  } catch (err) {
    return { ok: false, reason: `El sello no se puede comprobar: ${err instanceof Error ? err.message : String(err)}.` };
  }
}
