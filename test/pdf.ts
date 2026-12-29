// Lee el texto de los PDF que genera la aplicación, para comprobar qué dicen y qué no.
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib';

const WIN_ANSI = new TextDecoder('windows-1252');

/** Texto de cada página, línea a línea separadas por espacios. */
export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    return streams.flatMap((s) => (s instanceof PDFRawStream
      ? [...Buffer.from(decodePDFRawStream(s).decode()).toString('latin1').matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map((m) => WIN_ANSI.decode(Buffer.from(m[1] ?? '', 'hex')))
      : [])).join(' ');
  });
}

export const pdfText = async (bytes: Uint8Array): Promise<string> => (await pdfPages(bytes)).join(' ');

/** ¿Está esa frase? Los títulos van en mayúsculas, así que no se distinguen. */
export const says = (text: string, part: string): boolean => text.toLocaleUpperCase('es').includes(part.toLocaleUpperCase('es'));
