// Justificante del servicio (AF-39): el documento acreditativo que exige el Decret 90/2008, art. 5.3, con los
// productos y lotes del art. 10.3. Se entrega al terminar cada sesión. No lleva datos de salud.
import { personName, reference } from '../domain/record.js';
import type { SignedRecord } from '../domain/record.js';
import type { Studio, WorkSession } from '../domain/types.js';
import { fmtDate } from '../domain/util.js';
import { dict } from '../i18n/index.js';
import { PRODUCT_COLUMNS, tr } from '../profile/types.js';
import type { ProductsDefinition } from '../profile/types.js';
import { letterhead } from './consent-pdf.js';
import type { PdfLook } from './consent-pdf.js';
import { Writer } from './pdf.js';

export interface ReceiptInput {
  record: SignedRecord;
  /** Datos del estudio en el momento de la sesión. */
  studio: Studio;
  session: Omit<WorkSession, 'document'>;
  /** Columnas de los productos de este servicio, si los usa. */
  products: ProductsDefinition | null;
}

/** Referencia del justificante: la del consentimiento con la sesión, y la versión si se ha corregido. */
export function receiptReference(consentId: string, session: number, version: number): string {
  return `${reference(consentId)}/${session}${version > 1 ? `.${version}` : ''}`;
}

export async function buildReceiptPdf({ record, studio, session, products }: ReceiptInput, look: PdfLook): Promise<Buffer> {
  const lang = record.idioma;
  const t = dict(lang).pdf;
  const { servicio, persona } = record;
  const ref = receiptReference(record.id, session.session, session.version);
  const title = t.receiptTitle(servicio.nombre.toLocaleLowerCase(lang));
  const now: SignedRecord['estudio'] = {
    id: studio.id, nombre: studio.name, titular: studio.legalName || studio.name, nif: studio.cif, autorizacion: studio.authorization,
    direccion: studio.address, poblacion: studio.city, telefono: studio.phone, correo: studio.email,
  };
  const w = await Writer.create({
    title: `${title}. ${personName(record)}`, author: studio.name, lang, date: new Date(session.createdAt), keywords: [record.id, ref], accent: look.accent,
  });
  await w.header({
    logo: look.logo, name: studio.name, lines: [...(look.logo ? [studio.name] : []), ...letterhead(now, t.authorization)],
    title, reference: `${t.reference}: ${ref}`,
  });
  w.soft(t.receiptLead, { gap: 1 });
  w.soft(t.receiptConsent(reference(record.id), fmtDate(record.evidencias.firmado)), { gap: session.version > 1 ? 1 : 4 });
  if (session.version > 1) w.soft(t.receiptVersion(session.version));

  w.heading(t.receiptClient).fields([
    [t.fullName, personName(record)],
    [`${t.document} (${t.documentTypes[persona.tipo_documento]})`, persona.documento],
  ]);
  w.heading(t.receiptDone).fields([
    [t.serviceName, servicio.nombre],
    [t.receiptDate, fmtDate(session.date)],
    [t.receiptApplicator, session.applicator],
    [t.receiptSession, String(session.session)],
    [servicio.zona.pregunta, servicio.zona.respuesta],
    [servicio.descripcion.pregunta, servicio.descripcion.respuesta],
  ]);

  if (products && session.products.length) {
    const cols = PRODUCT_COLUMNS.filter((c) => products.columns[c]);
    w.heading(tr(products.title, lang));
    w.table(cols.map((c) => tr(products.columns[c] ?? { es: c }, lang)), session.products.map((p) => cols.map((c) => (c === 'expiry' ? fmtDate(p[c]) || p[c] : p[c]))));
  }
  const filled = session.fields.filter((f) => f.respuesta);
  if (filled.length) w.heading(t.receiptMaterials).fields(filled.map((f) => [f.pregunta, f.respuesta]));

  const care = record.informacion.find((s) => s.clave === 'cuidados');
  if (care) w.heading(t.receiptCare).section('', care.texto);
  w.space(4).text(t.receiptKeep, { bold: true, size: 9 });

  return w.finish(t.footerReceipt(studio.name, ref), t.page);
}
