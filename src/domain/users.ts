// Cuentas por persona y permisos del panel (AF-17). Dos roles: dueño y empleado.
import crypto from 'node:crypto';
import type { Store } from '../storage/store.js';
import type { AnaxUser, Role, StudioUser } from './types.js';
import { checkPassword, hashPassword, id, str } from './util.js';

export const MIN_PASSWORD = 10;
/** Mensaje único para cualquier fallo de acceso: no dice si el correo existe. */
export const LOGIN_ERROR = 'Correo o contraseña incorrectos';

/**
 * Qué puede hacer cada rol en el panel. «datos»: sacar datos de la aplicación o borrarlos (expedientes, la copia de
 * una persona, el libro de registro en un fichero, bloquear y suprimir fichas).
 */
export type Permission = 'consentimientos' | 'clientes' | 'registro' | 'qr' | 'cumpleanos' | 'correos' | 'ajustes' | 'usuarios' | 'datos';

const PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  dueño: new Set(['consentimientos', 'clientes', 'registro', 'qr', 'cumpleanos', 'correos', 'ajustes', 'usuarios', 'datos']),
  empleado: new Set(['consentimientos', 'clientes', 'registro', 'qr']),
};

export function can(user: Pick<StudioUser, 'role'>, perm: Permission): boolean {
  return PERMISSIONS[user.role].has(perm);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function passwordProblem(password: string): string | null {
  return password.length < MIN_PASSWORD ? `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` : null;
}

// Hash de relleno: si el correo no existe se comprueba igual, para tardar lo mismo.
const DUMMY = hashPassword('contraseña-de-relleno-para-igualar-tiempos');

/** Devuelve la cuenta si la contraseña es correcta, no es una provisional caducada y la cuenta está activa. */
function verified<T extends AnaxUser>(user: T | null, password: string, now: Date): T | null {
  const ok = checkPassword(password, user?.salt ?? DUMMY.salt, user?.passwordHash ?? DUMMY.hash);
  return user && ok && user.active && (!user.passwordUntil || new Date(user.passwordUntil) > now) ? user : null;
}

export async function authenticate(store: Store, email: string, password: string, now = new Date()): Promise<StudioUser | null> {
  return verified(await store.userByEmail(str(email, 160)), password, now);
}

export async function authenticateAnax(store: Store, email: string, password: string, now = new Date()): Promise<AnaxUser | null> {
  return verified(await store.anaxUserByEmail(str(email, 160)), password, now);
}

/** Días que vale una contraseña provisional. */
export const TEMPORARY_DAYS = 7;
/** Sin letras ni números que se confundan al dictarla. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Contraseña provisional para dar en mano, como «k7mt-4hxp-w9rd». Quien la usa tiene que cambiarla al entrar. */
export function temporaryPassword(now = new Date()): { password: string; until: string } {
  const group = (): string => Array.from({ length: 4 }, () => LETTERS.charAt(crypto.randomInt(LETTERS.length))).join('');
  return { password: [group(), group(), group()].join('-'), until: new Date(now.getTime() + TEMPORARY_DAYS * 86400000).toISOString() };
}

/** La cuenta con una contraseña nueva. `until`: es provisional. */
export function withPassword<T extends AnaxUser>(user: T, password: string, until: string | null = null): T {
  const pw = hashPassword(password);
  return { ...user, salt: pw.salt, passwordHash: pw.hash, passwordUntil: until };
}

export function newAnaxUser(input: { email: string; name: string; password: string; until: string | null }): AnaxUser {
  return withPassword({
    id: id('ax_'), email: input.email.trim().toLowerCase(), name: input.name.trim(), salt: '', passwordHash: '', passwordUntil: null,
    active: true, createdAt: new Date().toISOString(),
  }, input.password, input.until);
}

export function newUser(input: { studioId: string; email: string; name: string; role: Role; password: string }): StudioUser {
  const pw = hashPassword(input.password);
  return {
    id: id('us_'), studioId: input.studioId, email: input.email.trim().toLowerCase(), name: input.name.trim(),
    role: input.role, salt: pw.salt, passwordHash: pw.hash, passwordUntil: null, active: true, createdAt: new Date().toISOString(),
  };
}

export type FormErrors = Record<string, string>;

/** Alta de un empleado por el dueño, con sus validaciones. */
export async function createEmployee(store: Store, studioId: string, body: Record<string, unknown>): Promise<{ errors: FormErrors } | { user: StudioUser }> {
  const name = str(body.name, 80);
  const email = str(body.email, 160).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const errors: FormErrors = {};
  if (!name) errors.name = 'Escribe su nombre';
  if (!EMAIL_RE.test(email)) errors.email = 'Revisa el correo: tiene que ser como nombre@dominio.com';
  else if (await store.userByEmail(email)) errors.email = 'Ya hay una cuenta con ese correo';
  const pwErr = passwordProblem(password);
  if (pwErr) errors.password = pwErr;
  if (Object.keys(errors).length) return { errors };
  const user = newUser({ studioId, email, name, role: 'empleado', password });
  await store.saveUser(user);
  return { user };
}
