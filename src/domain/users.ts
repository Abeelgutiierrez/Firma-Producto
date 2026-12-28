// Cuentas por persona y permisos del panel (AF-17). Dos roles: dueño y empleado.
import type { Store } from '../storage/store.js';
import type { Role, StudioUser } from './types.js';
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function passwordProblem(password: string): string | null {
  return password.length < MIN_PASSWORD ? `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` : null;
}

// Hash de relleno: si el correo no existe se comprueba igual, para tardar lo mismo.
const DUMMY = hashPassword('contraseña-de-relleno-para-igualar-tiempos');

/** Devuelve el usuario si el correo y la contraseña son correctos y la cuenta está activa. */
export async function authenticate(store: Store, email: string, password: string): Promise<StudioUser | null> {
  const user = await store.userByEmail(str(email, 160));
  const ok = checkPassword(password, user?.salt ?? DUMMY.salt, user?.passwordHash ?? DUMMY.hash);
  return user && ok && user.active ? user : null;
}

export function newUser(input: { studioId: string; email: string; name: string; role: Role; password: string }): StudioUser {
  const pw = hashPassword(input.password);
  return {
    id: id('us_'), studioId: input.studioId, email: input.email.trim().toLowerCase(), name: input.name.trim(),
    role: input.role, salt: pw.salt, passwordHash: pw.hash, active: true, createdAt: new Date().toISOString(),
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
