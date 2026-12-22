// Cambio y recuperación de contraseña (AF-19).
// - Cambio: desde «Mi cuenta», pidiendo la actual.
// - Recuperación: enlace de un solo uso que caduca en una hora; solo se guarda el SHA-256 del token.
//   La respuesta al pedirlo es siempre la misma, exista o no la cuenta.
import crypto from 'node:crypto';
import { brandColor, brandedEmail } from './email-layout.js';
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

export function resetEmail(studio: Studio, user: StudioUser, url: string): { subject: string; html: string; storedHtml: string } {
  const subject = `Crea una contraseña nueva · Panel de ${studio.name}`;
  const body = (action: string): string => brandedEmail(studio, subject, `<tr><td style="padding:30px 28px 10px;font-size:15px;line-height:1.6">
<div style="font-size:22px;font-weight:700;margin-bottom:14px">Hola, ${esc(user.name)}</div>
<p style="margin:0 0 14px">Alguien ha pedido una contraseña nueva para tu cuenta del panel de ${esc(studio.name)}. Si has sido tú, pulsa el botón.</p>
</td></tr>
<tr><td style="padding:4px 28px 22px" align="center">${action}</td></tr>
<tr><td style="padding:0 28px 28px;font-size:13px;color:#6b6b76;line-height:1.5">
<p style="margin:0 0 10px">El enlace vale una hora y solo se puede usar una vez.</p>
<p style="margin:0">Si no lo has pedido tú, ignora este correo: tu contraseña no cambia.</p>
</td></tr>`);
  const button = `<a href="${esc(url)}" style="display:inline-block;background:${brandColor(studio)};color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:10px">Crear contraseña nueva</a>`;
  const placeholder = '<span style="display:inline-block;border:1px dashed #b5b5bd;color:#6b6b76;padding:12px 20px;border-radius:10px">[Enlace de un solo uso, no se guarda]</span>';
  return { subject, html: body(button), storedHtml: body(placeholder) };
}

/**
 * Si el correo es de una cuenta activa, crea un enlace y lo envía. No devuelve nada que permita saber
 * si la cuenta existe: quien llama responde siempre RESET_SENT.
 */
export async function requestReset(deps: MailDeps & { baseUrl: string }, rawEmail: unknown, now = new Date()): Promise<void> {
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
  const mail = resetEmail(studio, user, `${deps.baseUrl}/panel/restablecer/${token}`);
  await deliver(deps, {
    studioId: studio.id, clientId: null, kind: 'recuperacion', to: user.email, subject: mail.subject, html: mail.html,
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
