// Baja de las comunicaciones comerciales (AF-14): enlace de un clic en cada correo comercial y cabeceras
// List-Unsubscribe / List-Unsubscribe-Post (RFC 8058) para el botón «Cancelar suscripción» del programa de correo.
//
// El enlace no guarda nada en la base: es un token firmado con HMAC (clave derivada de DATA_KEYS) sobre los
// identificadores internos del estudio y del cliente, que son aleatorios. La URL no lleva nombre, correo ni DNI.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import type { Store } from '../storage/store.js';
import type { Client, MarketingSource } from './types.js';

const PURPOSE = 'baja-comercial';
const TOKEN_RE = /^([A-Za-z0-9_-]{1,20})\.([\w-]{1,40})\.([\w-]{1,40})\.([A-Za-z0-9_-]{43})$/;

function mac(key: Buffer, studioId: string, clientId: string): string {
  return crypto.createHmac('sha256', key).update(`baja:${studioId}:${clientId}`).digest('base64url');
}

/** Token del enlace de baja de un cliente, firmado con la clave vigente. */
export function unsubscribeToken(keys: KeyRing, client: Pick<Client, 'id' | 'studioId'>): string {
  const key = keys.macKey(PURPOSE) as Buffer;
  return [keys.current.id, client.studioId, client.id, mac(key, client.studioId, client.id)].join('.');
}

/**
 * Comprueba la firma. Vale con cualquier clave que siga en DATA_KEYS, así que los enlaces de correos antiguos
 * siguen funcionando tras una rotación mientras no se retire la clave vieja.
 */
export function verifyUnsubscribeToken(keys: KeyRing, token: string): { studioId: string; clientId: string } | null {
  const m = TOKEN_RE.exec(token);
  if (!m) return null;
  const [, keyId, studioId, clientId, sig] = m as unknown as [string, string, string, string, string];
  const key = keys.macKey(PURPOSE, keyId);
  if (!key) return null;
  const expected = Buffer.from(mac(key, studioId, clientId));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? { studioId, clientId } : null;
}

export function unsubscribeUrl(baseUrl: string, token: string): string {
  return `${baseUrl}/baja/${token}`;
}

/** Cabeceras para que Gmail, Outlook o Apple Mail ofrezcan la baja con un botón (POST sin confirmación). */
export function unsubscribeHeaders(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

/**
 * Retira el permiso de promociones y deja la fecha y el origen en la ficha y en el registro de accesos.
 * Devuelve false si ya estaba de baja (no se toca la fecha de la primera baja).
 */
export async function unsubscribe(
  store: Store, client: Client, source: MarketingSource,
  { now = new Date(), userId = null as string | null, ip = null as string | null } = {},
): Promise<boolean> {
  if (!client.marketing) return false;
  const at = now.toISOString();
  Object.assign(client, { marketing: false, marketingAt: at, marketingSource: source, updatedAt: at });
  await store.saveClient(client);
  await store.logAccess({ studioId: client.studioId, userId, action: 'baja_comercial', target: client.id, ip });
  return true;
}
