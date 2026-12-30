// Alta y baja de estudios por ANAX (AF-32). Sin autoservicio: lo usa el comando scripts/estudios.ts.
//
// Ciclo de vida: alta (pendiente) → activar al registrar el contrato de encargado (AF-24) → activo
// → baja (cerrado: nadie entra y el formulario no acepta firmas) → exportar para devolver los datos → borrar.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BusinessProfile } from '../profile/types.js';
import type { Store } from '../storage/store.js';
import type { Deps } from './consents.js';
import { csv } from './csv.js';
import { buildDossier } from './dossier.js';
import { brandedEmail, mailButton, mailButtonStored, mailSmall, mailText, mailTitle } from './email-layout.js';
import { cleanDocument, isTaxId, TAX_ID_ERROR } from './identity.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import { hashResetToken } from './passwords.js';
import type { BirthdayConfig, Studio, StudioUser } from './types.js';
import { EMAIL_RE, newUser, temporaryPassword, withPassword } from './users.js';
import { esc, id } from './util.js';

/** Felicitación con la que empieza un estudio nuevo; la cambia en «Cumpleaños». */
export const DEFAULT_BIRTHDAY: BirthdayConfig = {
  enabled: true,
  discount: 10,
  validDays: 365,
  subject: 'Feliz cumpleaños, {nombre}: tienes un {descuento} de regalo',
  body: 'Hoy es tu día y en {estudio} queremos celebrarlo contigo.\n\nTe regalamos un {descuento} en tu próxima sesión. Enseña este código al reservar.\n\n¡Te esperamos!',
  translations: {
    ca: {
      subject: 'Per molts anys, {nombre}: tens un {descuento} de regal',
      body: 'Avui és el teu dia i a {estudio} el volem celebrar amb tu.\n\nEt regalem un {descuento} a la teva pròxima sessió. Ensenya aquest codi quan reservis.\n\nT’hi esperem!',
    },
  },
};

/** La invitación del primer dueño vale una semana (la recuperación normal, una hora). */
export const INVITE_DAYS = 7;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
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
  /** Titular, si no es el nombre comercial. */
  legalName?: string;
  /** Número de la autorización municipal o sanitaria. */
  authorization?: string;
  phone?: string;
  email?: string;
  /** Ruta de un PNG o JPG con el logo. */
  logoFile?: string;
  /** No atiende a menores de 18 años. */
  adultsOnly?: boolean;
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

export async function validateNewStudio(store: Store, profile: BusinessProfile, input: NewStudioInput): Promise<StudioErrors> {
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
  const known = profile.services.map((s) => s.key);
  const bad = (input.services ?? []).filter((s) => !known.includes(s));
  if (bad.length) errors.services = `Servicios desconocidos: ${bad.join(', ')} (los del perfil: ${known.join(', ')}).`;
  if (input.cif?.trim() && !isTaxId(cleanDocument(input.cif))) errors.cif = `${TAX_ID_ERROR}.`;
  if (input.email && !EMAIL_RE.test(input.email)) errors.email = 'El correo del estudio no es válido.';
  return errors;
}

function inviteEmail(deps: Pick<MailDeps, 'profile' | 'baseUrl'>, studio: Studio, user: StudioUser, url: string): { subject: string; html: string; storedHtml: string } {
  const subject = `Crea tu contraseña del panel de ${studio.name}`;
  const label = 'Crear mi contraseña';
  const look = { profile: deps.profile, studio, baseUrl: deps.baseUrl, lang: 'es' as const };
  const body = (button: string): string => brandedEmail(look, subject, [
    mailTitle(`Hola, ${user.name}`),
    mailText(`<p style="margin:0 0 14px">Ya tienes cuenta en el panel de ${esc(studio.name)}. Para entrar, crea tu contraseña.</p>
<p style="margin:0">Después revisa en Ajustes los datos del estudio (titular, NIF, dirección y número de autorización): salen en los documentos que firma cada cliente.</p>`),
    button,
    mailSmall(look, `El enlace vale ${INVITE_DAYS} días y solo se puede usar una vez. Si caduca, usa «He olvidado la contraseña» en la pantalla de acceso.<br><br>El formulario para tus clientes se activará cuando quede registrado el contrato de encargado del tratamiento.`),
  ].join('\n'));
  return { subject, html: body(mailButton(look, label, url)), storedHtml: body(mailButtonStored(look, label)) };
}

/** Invitación (o reenvío) para que el dueño cree su contraseña. Crea un enlace nuevo de INVITE_DAYS días. */
export async function sendInvite(deps: MailDeps, studio: Studio, user: StudioUser, now = new Date()): Promise<{ status: string; url: string }> {
  const token = crypto.randomBytes(32).toString('base64url');
  await deps.store.savePasswordReset({
    tokenHash: hashResetToken(token), studioId: studio.id, userId: user.id, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + INVITE_DAYS * 86400000).toISOString(), usedAt: null,
  });
  const url = `${deps.baseUrl}/panel/restablecer/${token}`;
  const mail = inviteEmail(deps, studio, user, url);
  const sent = await deliver(deps, {
    studioId: studio.id, clientId: null, kind: 'invitacion', to: user.email, subject: mail.subject, html: mail.html, fromName: studio.name,
    storedHtml: mail.storedHtml, now, userId: null,
  });
  return { status: sent.status, url };
}

/**
 * Alta: crea el estudio pendiente de contrato y su primer dueño, sin contraseña utilizable. Para que entre hace falta
 * una invitación (sendInvite) o una contraseña provisional (giveAccess). Con errores de validación no crea nada.
 */
export async function registerStudio(deps: Pick<MailDeps, 'store' | 'profile'>, input: NewStudioInput, now = new Date()):
  Promise<{ errors: StudioErrors } | { studio: Studio; owner: StudioUser }> {
  const { profile } = deps;
  const errors = await validateNewStudio(deps.store, profile, input);
  if (Object.keys(errors).length) return { errors };
  const studio: Studio = {
    id: id('st_'), slug: input.slug, name: input.name.trim(), legalName: input.legalName?.trim() ?? '',
    authorization: input.authorization?.trim() ?? '', color: input.color ?? profile.brand.theme.colors.brand,
    services: input.services?.length ? input.services : profile.services.map((s) => s.key),
    artists: (input.artists ?? []).map((a) => a.trim()).filter(Boolean), artistServices: {},
    city: input.city?.trim() ?? '', address: input.address?.trim() ?? '', cif: cleanDocument(input.cif),
    phone: input.phone?.trim() ?? '', email: input.email?.trim().toLowerCase() ?? '',
    logo: input.logoFile ? logoFromFile(input.logoFile) : null,
    birthday: { ...DEFAULT_BIRTHDAY }, createdAt: now.toISOString(),
    status: 'pendiente', dpa: null, textsApproved: null, closedAt: null, adultsOnly: input.adultsOnly ?? false,
  };
  // Contraseña aleatoria que nadie conoce.
  const owner = newUser({ studioId: studio.id, email: input.ownerEmail, name: input.ownerName, role: 'dueño', password: crypto.randomBytes(32).toString('base64url') });
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  return { studio, owner };
}

/** Alta con la invitación por correo, para que el dueño cree su contraseña. */
export async function createStudio(deps: MailDeps, input: NewStudioInput, now = new Date()):
  Promise<{ errors: StudioErrors } | { studio: Studio; owner: StudioUser; invite: { status: string; url: string } }> {
  const made = await registerStudio(deps, input, now);
  return 'errors' in made ? made : { ...made, invite: await sendInvite(deps, made.studio, made.owner, now) };
}

/** Quien lleva el estudio: su primer dueño activo. */
export const ownerOf = async (store: Store, studio: Studio): Promise<StudioUser | null> => (await store.usersOf(studio.id)).find((u) => u.role === 'dueño' && u.active) ?? null;

/**
 * Contraseña provisional para dar en mano: la anterior y los enlaces pendientes dejan de valer. Solo se puede ver ahora.
 * `email`: para corregir el correo con el que entra. Quien llama cierra sus sesiones.
 */
export async function giveAccess(store: Store, user: StudioUser, email = user.email, now = new Date()): Promise<{ error: string } | { user: StudioUser; password: string }> {
  const address = email.trim().toLowerCase();
  if (!EMAIL_RE.test(address)) return { error: 'Revisa el correo: tiene que ser como nombre@dominio.com' };
  const taken = await store.userByEmail(address);
  if (taken && taken.id !== user.id) return { error: 'Ya hay una cuenta con ese correo' };
  const { password, until } = temporaryPassword(now);
  const next = withPassword({ ...user, email: address }, password, until);
  await store.saveUser(next);
  await store.usePasswordResets(user.id, now);
  return { user: next, password };
}

/** Activa el estudio al registrar la aceptación del contrato de encargado (AF-24): versión, quién, cuándo y qué textos ha aprobado. */
export async function activateStudio(store: Store, studio: Studio, dpa: { version: string; acceptedBy: string; acceptedAt?: Date; texts?: string }): Promise<Studio> {
  if (studio.status === 'baja') throw new Error('El estudio está de baja: no se puede activar.');
  if (!dpa.version.trim()) throw new Error('Falta la versión del contrato de encargado.');
  if (!dpa.acceptedBy.trim()) throw new Error('Falta quién firmó o aceptó el contrato.');
  const updated: Studio = {
    ...studio, status: 'activo', textsApproved: dpa.texts ?? studio.textsApproved,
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

/**
 * Copia para devolver al estudio: sus clientes, sus consentimientos y quién los ha consultado, en CSV (separados por
 * «;», se abren en Excel), y una carpeta por consentimiento con todo lo que hay de él, descifrado. Contiene datos
 * personales y de salud: se entrega al estudio por un canal seguro y se borra después.
 * `problems`: consentimientos a los que les falta un documento o que no cuadran.
 */
export async function exportStudio(deps: Pick<Deps, 'store' | 'pdfs'>, studio: Studio, dir: string): Promise<{ clients: number; consents: number; files: number; problems: string[] }> {
  const { store } = deps;
  fs.mkdirSync(dir, { recursive: true });
  const clients = await store.clientsOf(studio.id);
  fs.writeFileSync(path.join(dir, 'clientes.csv'), csv([
    ['id', 'nombre', 'apellidos', 'documento', 'nacimiento', 'correo', 'telefono', 'direccion', 'idioma', 'promociones', 'promociones_desde', 'documento_comprobado', 'bloqueada', 'alta'],
    ...clients.map((c) => [c.id, c.firstName, c.lastName, c.dni, c.birthDate, c.email, c.phone, c.address, c.lang, c.marketing ? 'sí' : 'no', c.marketingAt, c.verifiedAt, c.blockedAt, c.createdAt]),
  ]));
  const consents = await store.consentsOf(studio.id);
  fs.writeFileSync(path.join(dir, 'consentimientos.csv'), csv([
    ['id', 'cliente', 'firmado', 'estado', 'servicio', 'zona', 'profesional', 'firmante', 'documento', 'edad', 'version_textos', 'huella_sha256', 'carpeta'],
    ...consents.map((c) => [c.id, c.clientId, c.signedAt, c.status, c.service, c.zone, c.artist, c.signerName, c.signerDocument, c.ageAtSigning, c.textsVersion, c.signHash, `consentimientos/${c.id}`]),
  ]));
  fs.writeFileSync(path.join(dir, 'accesos.csv'), csv([
    ['momento', 'persona', 'accion', 'sobre', 'ip'],
    ...(await store.accessLogOf(studio.id)).map((a) => [a.at, a.userName, a.action, a.target, a.ip]),
  ]));
  let files = 0;
  const problems: string[] = [];
  for (const c of consents) {
    const folder = path.join(dir, 'consentimientos', c.id);
    fs.mkdirSync(folder, { recursive: true });
    const all = await buildDossier(deps, c);
    if (!all.ok) problems.push(c.id);
    for (const f of all.files) {
      fs.writeFileSync(path.join(folder, path.basename(f.name)), f.data);
      files++;
    }
  }
  return { clients: clients.length, consents: consents.length, files, problems };
}

/** Borrado definitivo. Solo de un estudio de baja y escribiendo su dirección para confirmar. */
export async function deleteStudio(store: Store, studio: Studio, confirmSlug: string): Promise<void> {
  if (studio.status !== 'baja') throw new Error('Primero hay que dar de baja el estudio (y exportar sus datos).');
  if (confirmSlug !== studio.slug) throw new Error(`Para confirmar, escribe la dirección del estudio: ${studio.slug}`);
  await store.deleteStudio(studio.id);
}

/** Datos que salen en los documentos y todavía faltan. */
export function studioGaps(s: Studio): string[] {
  const needed: Array<[string, string]> = [['titular', s.legalName], ['NIF', s.cif], ['número de autorización', s.authorization], ['dirección', s.address], ['población', s.city], ['correo de contacto', s.email]];
  return needed.filter(([, v]) => !v).map(([k]) => k);
}
