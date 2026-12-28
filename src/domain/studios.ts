// Alta y baja de estudios por ANAX (AF-32). Sin autoservicio: lo usa el comando scripts/estudios.ts.
//
// Ciclo de vida: alta (pendiente) → activar al registrar el contrato de encargado (AF-24) → activo
// → baja (cerrado: nadie entra y el formulario no acepta firmas) → exportar para devolver los datos → borrar.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Store, PdfStorage } from '../storage/store.js';
import { isServiceKey } from './content.js';
import { brandColor, brandedEmail } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import { hashResetToken } from './passwords.js';
import type { BirthdayConfig, ServiceKey, Studio, StudioUser } from './types.js';
import { newUser } from './users.js';
import { esc, id } from './util.js';

/** Felicitación con la que empieza un estudio nuevo; la cambia en «Cumpleaños». */
export const DEFAULT_BIRTHDAY: BirthdayConfig = {
  enabled: true,
  discount: 10,
  validDays: 365,
  subject: '¡Feliz cumpleaños, {nombre}! Tienes un {descuento} de regalo 🎁',
  body: 'Hoy es tu día y en {estudio} queremos celebrarlo contigo.\n\nTe regalamos un {descuento} de descuento en tu próxima sesión. Solo tienes que enseñar el código al reservar.\n\n¡Te esperamos!',
};

/** La invitación del primer dueño vale una semana (la recuperación normal, una hora). */
export const INVITE_DAYS = 7;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGO_MAX_BYTES = 400 * 1024;

export interface NewStudioInput {
  name: string;
  slug: string;
  ownerName: string;
  ownerEmail: string;
  color?: string;
  services?: string[];
  artists?: string[];
  city?: string;
  address?: string;
  cif?: string;
  phone?: string;
  email?: string;
  /** Ruta de un PNG o JPG con el logo. */
  logoFile?: string;
}

export type StudioErrors = Record<string, string>;

/** Logo de un fichero PNG o JPG como data URL (como lo guarda Ajustes). */
export function logoFromFile(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const type = ext === '.png' ? 'png' : ext === '.jpg' || ext === '.jpeg' ? 'jpeg' : null;
  if (!type) throw new Error('El logo debe ser PNG o JPG.');
  const bytes = fs.readFileSync(file);
  if (bytes.length > LOGO_MAX_BYTES) throw new Error(`El logo ocupa más de ${LOGO_MAX_BYTES / 1024} KB.`);
  return `data:image/${type};base64,${bytes.toString('base64')}`;
}

export async function validateNewStudio(store: Store, input: NewStudioInput): Promise<StudioErrors> {
  const errors: StudioErrors = {};
  if (!input.name?.trim()) errors.name = 'Falta el nombre del estudio.';
  if (!SLUG_RE.test(input.slug ?? '') || input.slug.length < 3 || input.slug.length > 40) {
    errors.slug = 'La dirección del formulario solo admite minúsculas, números y guiones (3 a 40 caracteres).';
  } else if (await store.studioBySlug(input.slug)) errors.slug = `Ya hay un estudio con la dirección /s/${input.slug}.`;
  if (!input.ownerName?.trim()) errors.ownerName = 'Falta el nombre del responsable.';
  const email = (input.ownerEmail ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) errors.ownerEmail = 'El correo del responsable no es válido.';
  else if (await store.userByEmail(email)) errors.ownerEmail = 'Ese correo ya tiene una cuenta en ANAX Firma.';
  if (input.color && !/^#[0-9a-f]{6}$/i.test(input.color)) errors.color = 'El color debe ser hexadecimal, p. ej. #1F6FEB.';
  const bad = (input.services ?? []).filter((s) => !isServiceKey(s));
  if (bad.length) errors.services = `Servicios desconocidos: ${bad.join(', ')} (válidos: tatuaje, piercing, micropigmentacion).`;
  if (input.email && !EMAIL_RE.test(input.email)) errors.email = 'El correo del estudio no es válido.';
  return errors;
}

function inviteEmail(studio: Studio, user: StudioUser, url: string): { subject: string; html: string; storedHtml: string } {
  const subject = `Bienvenido a ANAX Firma · Crea tu contraseña del panel de ${studio.name}`;
  const body = (action: string): string => brandedEmail(studio, subject, `<tr><td style="padding:30px 28px 10px;font-size:15px;line-height:1.6">
<div style="font-size:22px;font-weight:700;margin-bottom:14px">Hola, ${esc(user.name)}</div>
<p style="margin:0 0 14px">Ya tienes cuenta de dueño en el panel de ${esc(studio.name)} en ANAX Firma. Para entrar, crea tu contraseña con el botón.</p>
<p style="margin:0 0 14px">Desde el panel podrás revisar la marca del estudio, añadir a tu equipo e imprimir el QR del mostrador.</p>
</td></tr>
<tr><td style="padding:4px 28px 22px" align="center">${action}</td></tr>
<tr><td style="padding:0 28px 28px;font-size:13px;color:#6b6b76;line-height:1.5">
<p style="margin:0 0 10px">El enlace vale ${INVITE_DAYS} días y solo se puede usar una vez. Si caduca, usa «¿Has olvidado la contraseña?» en la pantalla de acceso.</p>
<p style="margin:0">El formulario para tus clientes se activará cuando quede registrado el contrato de encargado del tratamiento.</p>
</td></tr>`);
  const button = `<a href="${esc(url)}" style="display:inline-block;background:${brandColor(studio)};color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:10px">Crear mi contraseña</a>`;
  const placeholder = '<span style="display:inline-block;border:1px dashed #b5b5bd;color:#6b6b76;padding:12px 20px;border-radius:10px">[Enlace de un solo uso, no se guarda]</span>';
  return { subject, html: body(button), storedHtml: body(placeholder) };
}

/** Invitación (o reenvío) para que el dueño cree su contraseña. Crea un enlace nuevo de INVITE_DAYS días. */
export async function sendInvite(deps: MailDeps & { baseUrl: string }, studio: Studio, user: StudioUser, now = new Date()): Promise<{ status: string; url: string }> {
  const token = crypto.randomBytes(32).toString('base64url');
  await deps.store.savePasswordReset({
    tokenHash: hashResetToken(token), studioId: studio.id, userId: user.id, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + INVITE_DAYS * 86400000).toISOString(), usedAt: null,
  });
  const url = `${deps.baseUrl}/panel/restablecer/${token}`;
  const mail = inviteEmail(studio, user, url);
  const sent = await deliver(deps, {
    studioId: studio.id, clientId: null, kind: 'invitacion', to: user.email, subject: mail.subject, html: mail.html,
    storedHtml: mail.storedHtml, now, userId: null,
  });
  return { status: sent.status, url };
}

/**
 * Alta: crea el estudio pendiente de contrato y su primer dueño, sin contraseña utilizable, y le envía la
 * invitación. Devuelve los errores de validación sin crear nada.
 */
export async function createStudio(deps: MailDeps & { baseUrl: string }, input: NewStudioInput, now = new Date()):
  Promise<{ errors: StudioErrors } | { studio: Studio; owner: StudioUser; invite: { status: string; url: string } }> {
  const errors = await validateNewStudio(deps.store, input);
  if (Object.keys(errors).length) return { errors };
  const studio: Studio = {
    id: id('st_'), slug: input.slug, name: input.name.trim(), color: input.color ?? '#1f1f24',
    services: (input.services?.length ? input.services : ['tatuaje']) as ServiceKey[],
    artists: (input.artists ?? []).map((a) => a.trim()).filter(Boolean),
    city: input.city?.trim() ?? '', address: input.address?.trim() ?? '', cif: input.cif?.trim() ?? '',
    phone: input.phone?.trim() ?? '', email: input.email?.trim().toLowerCase() ?? '',
    logo: input.logoFile ? logoFromFile(input.logoFile) : null,
    birthday: { ...DEFAULT_BIRTHDAY }, createdAt: now.toISOString(),
    status: 'pendiente', dpa: null, closedAt: null,
  };
  // Contraseña aleatoria que nadie conoce: el dueño crea la suya con la invitación.
  const owner = newUser({ studioId: studio.id, email: input.ownerEmail, name: input.ownerName, role: 'dueño', password: crypto.randomBytes(32).toString('base64url') });
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const invite = await sendInvite(deps, studio, owner, now);
  return { studio, owner, invite };
}

/** Activa el estudio al registrar la aceptación del contrato de encargado (AF-24): versión, quién y cuándo. */
export async function activateStudio(store: Store, studio: Studio, dpa: { version: string; acceptedBy: string; acceptedAt?: Date }): Promise<Studio> {
  if (studio.status === 'baja') throw new Error('El estudio está de baja: no se puede activar.');
  if (!dpa.version.trim()) throw new Error('Falta la versión del contrato de encargado.');
  if (!dpa.acceptedBy.trim()) throw new Error('Falta quién firmó o aceptó el contrato.');
  const updated: Studio = {
    ...studio, status: 'activo',
    dpa: { version: dpa.version.trim(), acceptedBy: dpa.acceptedBy.trim(), acceptedAt: (dpa.acceptedAt ?? new Date()).toISOString() },
  };
  await store.saveStudio(updated);
  return updated;
}

/**
 * Baja: cierra el formulario, desactiva a todo el equipo y cierra sus sesiones. Los datos se conservan
 * hasta exportarlos y borrarlos (docs/estudios.md).
 */
export async function closeStudio(store: Store, studio: Studio, endSessions: (userId: string) => Promise<void>, now = new Date()): Promise<Studio> {
  for (const user of await store.usersOf(studio.id)) {
    if (user.active) await store.saveUser({ ...user, active: false });
    await endSessions(user.id);
  }
  const closed: Studio = { ...studio, status: 'baja', closedAt: now.toISOString() };
  await store.saveStudio(closed);
  return closed;
}

const csvCell = (v: unknown): string => {
  const s = String(v ?? '');
  return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (rows: unknown[][]): string => '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

/**
 * Copia para devolver al estudio: sus clientes y consentimientos en CSV (separados por «;», se abren en Excel)
 * y todos los PDFs firmados, descifrados. Contiene datos personales y de salud: la carpeta se entrega al
 * estudio por un canal seguro y se borra después.
 */
export async function exportStudio(store: Store, pdfs: PdfStorage, studio: Studio, dir: string): Promise<{ clients: number; consents: number; pdfs: number }> {
  fs.mkdirSync(path.join(dir, 'pdf'), { recursive: true });
  const clients = await store.clientsOf(studio.id);
  fs.writeFileSync(path.join(dir, 'clientes.csv'), csv([
    ['id', 'nombre', 'apellidos', 'documento', 'nacimiento', 'correo', 'telefono', 'direccion', 'promociones', 'alta'],
    ...clients.map((c) => [c.id, c.firstName, c.lastName, c.dni, c.birthDate, c.email, c.phone, c.address, c.marketing ? 'sí' : 'no', c.createdAt]),
  ]));
  const consents = await store.consentsOf(studio.id);
  let files = 0;
  for (const c of consents) {
    const bytes = await pdfs.get(c.pdfFile);
    if (!bytes) continue;
    fs.writeFileSync(path.join(dir, 'pdf', path.basename(c.pdfFile)), bytes);
    files++;
  }
  fs.writeFileSync(path.join(dir, 'consentimientos.csv'), csv([
    ['id', 'cliente', 'fecha', 'servicio', 'zona', 'artista', 'pdf', 'huella_sha256'],
    ...consents.map((c) => [c.id, c.clientId, c.createdAt, c.service, c.zone, c.artist, path.basename(c.pdfFile), c.pdfHash]),
  ]));
  return { clients: clients.length, consents: consents.length, pdfs: files };
}

/** Borrado definitivo. Solo de un estudio de baja y escribiendo su dirección para confirmar. */
export async function deleteStudio(store: Store, studio: Studio, confirmSlug: string): Promise<void> {
  if (studio.status !== 'baja') throw new Error('Primero hay que dar de baja el estudio (y exportar sus datos).');
  if (confirmSlug !== studio.slug) throw new Error(`Para confirmar, escribe la dirección del estudio: ${studio.slug}`);
  await store.deleteStudio(studio.id);
}
