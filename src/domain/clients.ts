// Derechos de cada persona sobre sus datos (AF-40): corregirlos, llevárselos y que se borren.
// RGPD, arts. 15 a 20, y LOPDGDD, art. 32: lo que la ley obliga a conservar no se borra, se bloquea.
import { cleanDocument, documentType } from './identity.js';
import { EMAIL_RE, obj } from './consents.js';
import type { Deps, FormErrors } from './consents.js';
import { buildDossier } from './dossier.js';
import type { Client, Consent } from './types.js';
import { ageOn, fmtDate, str } from './util.js';
import type { ZipEntry } from './zip.js';

/** El Decret 90/2008 (arts. 7 y 10.3) obliga a guardar los consentimientos y los productos utilizados 3 años. */
export const LEGAL_MONTHS = 36;

/** Corrige la ficha. Lo ya firmado no cambia: conserva los datos que se firmaron. */
export async function correctClient(deps: Pick<Deps, 'store'>, client: Client, rawBody: unknown, now = new Date()): Promise<{ errors: FormErrors } | { client: Client; changed: string[] }> {
  const body = obj(rawBody);
  const errors: FormErrors = {};
  const document = cleanDocument(body.dni);
  const next: Client = {
    ...client, firstName: str(body.firstName, 80), lastName: str(body.lastName, 120), dni: document, birthDate: str(body.birthDate, 10),
    phone: str(body.phone, 30), email: str(body.email, 160).toLowerCase(), address: str(body.address, 200),
  };
  if (!next.firstName) errors.firstName = 'Escribe el nombre';
  if (!next.lastName) errors.lastName = 'Escribe los apellidos';
  if (!documentType(document, 'otro')) errors.dni = 'El documento no es válido';
  else if (document !== client.dni && await deps.store.clientByDocument(client.studioId, document)) errors.dni = 'Ya hay otra ficha con ese documento';
  const age = ageOn(next.birthDate, now);
  if (age === null || age < 0 || age > 115) errors.birthDate = 'La fecha no es válida';
  if (next.phone && next.phone.replace(/\D/g, '').length < 9) errors.phone = 'El teléfono no es válido';
  if (next.email && !EMAIL_RE.test(next.email)) errors.email = 'El correo no es válido';
  if (Object.keys(errors).length) return { errors };
  const changed = (['firstName', 'lastName', 'dni', 'birthDate', 'phone', 'email', 'address'] as const).filter((k) => next[k] !== client[k]);
  if (changed.length) {
    // Sin correo no hay a dónde mandar las promociones que aceptó.
    if (!next.email && next.marketing) Object.assign(next, { marketing: false, marketingAt: now.toISOString(), marketingSource: 'panel' });
    next.updatedAt = now.toISOString();
    await deps.store.saveClient(next);
  }
  return { client: next, changed };
}

/** Hasta cuándo hay que conservar un consentimiento: desde la firma o, si es posterior, desde su última sesión. */
async function keepUntil(deps: Pick<Deps, 'store'>, consent: Consent, months: number): Promise<Date> {
  const last = [consent.signedAt, ...(await deps.store.sessionsOf(consent.id)).map((w) => w.createdAt)].sort().at(-1) as string;
  const d = new Date(last);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export type ErasePlan = { action: 'suprimir' } | { action: 'bloquear'; until: string };

/** Qué se puede hacer si pide que se borren sus datos: borrarlos ya o bloquearlos hasta que acabe el plazo legal. */
export async function erasePlan(deps: Pick<Deps, 'store'>, client: Client, months: number | null, now = new Date()): Promise<ErasePlan> {
  let until = now;
  for (const c of await deps.store.consentsOfClient(client.studioId, client.id)) {
    const d = await keepUntil(deps, c, Math.max(LEGAL_MONTHS, months ?? 0));
    if (d > until) until = d;
  }
  return until > now ? { action: 'bloquear', until: until.toISOString() } : { action: 'suprimir' };
}

export async function eraseClient(deps: Pick<Deps, 'store'>, client: Client, months: number | null, now = new Date()): Promise<ErasePlan> {
  const plan = await erasePlan(deps, client, months, now);
  if (plan.action === 'suprimir') {
    await deps.store.deleteClient(client.studioId, client.id);
    return plan;
  }
  for (const c of await deps.store.consentsOfClient(client.studioId, client.id)) await deps.store.expireCopyLinks(client.studioId, c.id, now);
  await deps.store.blockClient(client.studioId, client.id, now);
  return plan;
}

/** Todo lo que el estudio tiene de una persona, para dárselo (derechos de acceso y portabilidad). */
export async function clientFiles(deps: Pick<Deps, 'store' | 'pdfs'>, client: Client): Promise<ZipEntry[]> {
  const { store } = deps;
  const [consents, mails] = await Promise.all([store.consentsOfClient(client.studioId, client.id), store.mailsOfClient(client.studioId, client.id)]);
  const data = {
    ficha: {
      nombre: client.firstName, apellidos: client.lastName, documento: client.dni, nacimiento: client.birthDate, telefono: client.phone,
      correo: client.email, direccion: client.address, idioma: client.lang, alta: client.createdAt, ultima_actualizacion: client.updatedAt,
      documento_comprobado: client.verifiedAt,
    },
    promociones: { acepta: client.marketing, desde: client.marketingAt, como: client.marketingSource },
    consentimientos: consents.map((c) => ({ id: c.id, firmado: c.signedAt, servicio: c.service, zona: c.zone, estado: c.status, carpeta: `consentimientos/${c.id}/` })),
    correos_enviados: mails.map((m) => ({ fecha: m.createdAt, a: m.to, asunto: m.subject, tipo: m.kind, estado: m.status })),
  };
  const files: ZipEntry[] = [
    {
      name: 'LEEME.txt',
      data: `Datos de ${client.firstName} ${client.lastName} (${client.dni}, ${fmtDate(client.birthDate)})\n\ndatos.json: la ficha, los permisos y la lista de consentimientos y correos.\nconsentimientos/: una carpeta por consentimiento, con sus documentos y su historial.\n\nContiene datos de salud: guárdalo en un sitio seguro.\n`,
    },
    { name: 'datos.json', data: `${JSON.stringify(data, null, 2)}\n` },
  ];
  for (const c of consents) files.push(...(await buildDossier(deps, c, `consentimientos/${c.id}/`)).files);
  return files;
}
