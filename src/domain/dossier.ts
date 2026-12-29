// Expediente de un consentimiento (AF-36): todo lo que hay de él en un ZIP, con instrucciones para comprobarlo sin
// esta aplicación. Es lo que se entrega en una inspección, una reclamación o un juicio.
import type { Deps } from './consents.js';
import { recordText, reference } from './record.js';
import type { Consent, ConsentEvent, WorkSession } from './types.js';
import { APP_TZ, fmtInstant, sha256 } from './util.js';
import { verifyConsent } from './verify.js';
import type { ZipEntry } from './zip.js';

const EVENT_NAMES: Record<ConsentEvent['kind'], string> = {
  firmado: 'Firmado', comprobado: 'Comprobado: se puede empezar', aplazado: 'Aplazado', sesion: 'Sesión registrada', sellado: 'Sello de tiempo',
  copia_enviada: 'Documentos enviados por correo', copia_descargada: 'Documento descargado por la persona', revocado: 'Revocado', anulado: 'Anulado',
  imagenes_retiradas: 'Permiso de imágenes retirado', reaccion: 'Reacción adversa', nota: 'Nota',
};

const pretty = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

export function eventForExport(e: ConsentEvent): Record<string, unknown> {
  return { numero: e.seq, hecho: EVENT_NAMES[e.kind], momento: e.at, hora_local: fmtInstant(e.at), quien: e.userName || 'Automático o la propia persona', datos: e.data };
}

export function sessionForExport(w: WorkSession): Record<string, unknown> {
  return {
    sesion: w.session, version: w.version, fecha: w.date, aplicador: w.applicator,
    productos: w.products.map((p) => ({ marca: p.brand, nombre: p.name, lote: p.lot, caducidad: p.expiry, registro: p.registration })),
    datos: w.fields.map((f) => ({ pregunta: f.pregunta, respuesta: f.respuesta })), observaciones: w.notes, justificante: w.document,
    anotado: w.createdAt, anotado_por: w.createdBy,
  };
}

function readme(consent: Consent, files: Array<{ name: string; hash: string }>, sealed: boolean): string {
  const v2 = consent.schema === 2;
  return `EXPEDIENTE ${reference(consent.id)}
Preparado el ${fmtInstant(new Date().toISOString())}, hora de ${APP_TZ}.
Contiene datos personales y de salud. Entrégalo solo a quien tenga derecho a verlo.

QUÉ HAY
  ${consent.id}.pdf: el consentimiento tal como se firmó.
${sealed ? `  ${consent.id}-sellado.pdf: el mismo documento con un sello de tiempo de una autoridad externa.\n` : ''}\
${v2 ? '  datos-firmados.json: la copia exacta de lo que la persona leyó, contestó y firmó, con el trazo de su firma.\n' : '  datos-reconstruidos.json: los datos del consentimiento. Se firmó con una versión anterior, que no guardaba una copia exacta.\n'}\
  ${consent.id}-justificante-*.pdf: el documento acreditativo que se entregó en cada sesión.
  historial.json: qué se ha hecho con el consentimiento, cuándo y quién.
  sesiones.json: fechas, aplicadores, productos y lotes.
  verificacion.txt: el resultado de comprobarlo todo al preparar este expediente.

CÓMO COMPROBARLO SIN ESTA APLICACIÓN
${v2 ? `  1. La huella SHA-256 de datos-firmados.json tiene que ser la que está impresa al final del PDF:
       ${consent.signHash}
     En Windows:      certutil -hashfile datos-firmados.json SHA256
     En Mac o Linux:  shasum -a 256 datos-firmados.json
` : `  1. La huella impresa en el PDF es ${consent.signHash}.
     No se puede volver a calcular: aquella versión no guardaba los datos exactos con los que se hizo.
`}\
${sealed ? `  2. Abre ${consent.id}-sellado.pdf con Adobe Acrobat Reader y mira el panel de firmas: dice qué autoridad lo selló,
     cuándo, y si el documento ha cambiado desde entonces. También se puede subir al validador de la Comisión
     Europea: https://ec.europa.eu/digital-building-blocks/DSS/webapp-demo/validation
` : '  2. Este consentimiento no lleva sello de tiempo.\n'}
HUELLAS SHA-256 DE ESTOS FICHEROS
${files.map((f) => `  ${f.hash}  ${f.name}`).join('\n')}
`;
}

/** El expediente. `prefix`: carpeta dentro del ZIP. `ok`: está todo y nada ha cambiado desde que se firmó. */
export async function buildDossier(deps: Pick<Deps, 'store' | 'pdfs'>, consent: Consent, prefix = ''): Promise<{ files: ZipEntry[]; ok: boolean }> {
  const { store, pdfs } = deps;
  const [signed, events, sessions, docs, report] = await Promise.all([
    store.signedRecord(consent), store.eventsOf(consent.id), store.sessionsOf(consent.id), pdfs.list(consent.id), verifyConsent(deps, consent),
  ]);
  const files: ZipEntry[] = [];
  for (const d of docs) {
    const doc = await pdfs.get(consent.id, d.name).catch(() => null);
    if (doc) files.push({ name: d.name, data: doc.bytes });
  }
  if (signed) files.push(signed.text !== null ? { name: 'datos-firmados.json', data: signed.text } : { name: 'datos-reconstruidos.json', data: recordText(signed.record) });
  files.push({ name: 'historial.json', data: pretty(events.map(eventForExport)) });
  files.push({ name: 'sesiones.json', data: pretty(sessions.map(sessionForExport)) });
  const mark = { bien: 'CORRECTO', mal: 'NO CUADRA', no_consta: 'SIN DATOS' };
  files.push({ name: 'verificacion.txt', data: `${report.ok ? 'Todo cuadra.' : 'HAY COMPROBACIONES QUE NO CUADRAN.'}\n\n${report.checks.map((c) => `[${mark[c.result]}] ${c.name}\n    ${c.detail}`).join('\n')}\n` });
  const info = readme(consent, files.map((f) => ({ name: f.name, hash: sha256(f.data) })), docs.some((d) => d.kind === 'sellado'));
  return { files: [{ name: 'LEEME.txt', data: info }, ...files].map((f) => ({ ...f, name: prefix + f.name })), ok: report.ok };
}
