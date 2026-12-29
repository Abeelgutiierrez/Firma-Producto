// Cambio y recuperación de contraseña (AF-19).
// - Cambio: desde «Mi cuenta», pidiendo la actual.
// - Recuperación: enlace de un solo uso que caduca en una hora; solo se guarda el SHA-256 del token.
//   La respuesta al pedirlo es siempre la misma, exista o no la cuenta.
import crypto from 'node:crypto';
import { brandedEmail, mailButton, mailButtonStored, mailSmall, mailText, mailTitle } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { PasswordReset, Studio, StudioUser } from './types.js';
import { passwordProblem } from './users.js';
import { checkPassword, esc, hashPassword, str } from './util.js';

export const RESET_MINUTES = 60;
export const RESET_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Lo que se responde siempre al pedir la recuperación. */
export const RESET_SENT = 'Si hay una cuenta activa con ese correo, te hemos enviado un enlace para crear una contraseña nueva. Vale una hora.';

export const hashResetToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

export type PasswordErrors = Record<string, string>;

/** Comprueba la contraseña nueva y su repetición. */
function newPasswordErrors(password: string, repeat: string): PasswordErrors {
  const errors: PasswordErrors = {};
  const problem = passwordProblem(password);
  if (problem) errors.password = problem;
  else if (password !== repeat) errors.repeat = 'Las dos contraseñas no coinciden';
  return errors;
}

function withPassword(user: StudioUser, password: string): StudioUser {
  const pw = hashPassword(password);
  return { ...user, salt: pw.salt, passwordHash: pw.hash };
}

/** Cambio desde el panel. Quien llama cierra las demás sesiones. */
export function changePassword(user: StudioUser, body: Record<string, unknown>): { errors: PasswordErrors; wrongCurrent?: boolean } | { user: StudioUser } {
  const current = typeof body.current === 'string' ? body.current : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const repeat = typeof body.repeat === 'string' ? body.repeat : '';
  if (!checkPassword(current, user.salt, user.passwordHash)) return { errors: { current: 'La contraseña actual no es correcta' }, wrongCurrent: true };
  const errors = newPasswordErrors(password, repeat);
  if (!errors.password && checkPassword(password, user.salt, user.passwordHash)) errors.password = 'La nueva debe ser distinta de la actual';
  if (Object.keys(errors).length) return { errors };
  return { user: withPassword(user, password) };
}

export function resetEmail(deps: Pick<MailDeps, 'profile' | 'baseUrl'>, studio: Studio, user: StudioUser, url: string): { subject: string; html: string; storedHtml: string } {
  const subject = `Contraseña nueva para el panel de ${studio.name}`;
  const label = 'Crear contraseña nueva';
  const look = { profile: deps.profile, studio, baseUrl: deps.baseUrl, lang: 'es' as const };
  const body = (button: string): string => brandedEmail(look, subject, [
    mailTitle(`Hola, ${user.name}`),
    mailText(`Alguien ha pedido una contraseña nueva para tu cuenta del panel de ${esc(studio.name)}. Si has sido tú, pulsa el botón.`),
    button,
    mailSmall(look, 'El enlace vale una hora y solo se puede usar una vez.<br><br>Si no lo has pedido tú, ignora este correo: tu contraseña no cambia.'),
  ].join('\n'));
  return { subject, html: body(mailButton(look, label, url)), storedHtml: body(mailButtonStored(look, label)) };
}

/**
 * Si el correo es de una cuenta activa, crea un enlace y lo envía. No devuelve nada que permita saber
 * si la cuenta existe: quien llama responde siempre RESET_SENT.
 */
export async function requestReset(deps: MailDeps, rawEmail: unknown, now = new Date()): Promise<void> {
  const email = str(rawEmail, 160).toLowerCase();
  if (!email) return;
  const user = await deps.store.userByEmail(email);
  if (!user?.active) return;
  const studio = await deps.store.studioById(user.studioId);
  if (!studio) return;
  const token = crypto.randomBytes(32).toString('base64url');
  await deps.store.savePasswordReset({
    tokenHash: hashResetToken(token), studioId: studio.id, userId: user.id, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + RESET_MINUTES * 60000).toISOString(), usedAt: null,
  });
  const mail = resetEmail(deps, studio, user, `${deps.baseUrl}/panel/restablecer/${token}`);
  await deliver(deps, {
    studioId: studio.id, clientId: null, kind: 'recuperacion', to: user.email, subject: mail.subject, html: mail.html, fromName: studio.name,
    storedHtml: mail.storedHtml, now, userId: null,
  });
}

/** Usuario al que pertenece un enlace vigente (sin usar, sin caducar y con la cuenta activa). */
export async function userForReset(deps: Pick<MailDeps, 'store'>, token: string, now = new Date()): Promise<{ user: StudioUser; reset: PasswordReset } | null> {
  if (!RESET_TOKEN_RE.test(token)) return null;
  const reset = await deps.store.passwordResetByHash(hashResetToken(token));
  if (!reset || reset.usedAt || now.getTime() >= new Date(reset.expiresAt).getTime()) return null;
  const user = await deps.store.userById(reset.studioId, reset.userId);
  return user?.active ? { user, reset } : null;
}

/** Restablece con el enlace. Gasta todos los enlaces pendientes de esa persona. Quien llama cierra sus sesiones. */
export async function completeReset(deps: Pick<MailDeps, 'store'>, token: string, body: Record<string, unknown>, now = new Date()): Promise<{ invalid: true } | { errors: PasswordErrors } | { user: StudioUser }> {
  const found = await userForReset(deps, token, now);
  if (!found) return { invalid: true };
  const password = typeof body.password === 'string' ? body.password : '';
  const errors = newPasswordErrors(password, typeof body.repeat === 'string' ? body.repeat : '');
  if (Object.keys(errors).length) return { errors };
  const user = withPassword(found.user, password);
  await deps.store.saveUser(user);
  await deps.store.usePasswordResets(user.id, now);
  return { user };
}
