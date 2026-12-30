// Lo que el dueño cambia de su estudio desde el panel: datos, marca, servicios y felicitación de cumpleaños.
import { HEX_RE } from '../profile/color.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import { EMAIL_RE, list, obj } from './consents.js';
import type { FormErrors } from './consents.js';
import { cleanDocument, isTaxId, TAX_ID_ERROR } from './identity.js';
import { artistsFor, offeredServices } from './texts.js';
import type { BirthdayConfig, ServiceKey, Studio } from './types.js';
import { str } from './util.js';

const LOGO_RE = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/;
/** 400 KB de imagen son unos 550.000 caracteres en base64. */
const LOGO_MAX_CHARS = 560000;

/** El equipo, una fila por persona. Lo que hace cada una llega como «fila:servicio», porque una casilla sin marcar no se envía. */
function readTeam(keys: ServiceKey[], b: Record<string, unknown>): Pick<Studio, 'artists' | 'artistServices'> {
  const ticked = new Set(list(b.does).map(String));
  const team = new Map<string, Set<ServiceKey>>();
  for (const [i, v] of list(b.artists).slice(0, 60).entries()) {
    const name = str(v, 80);
    if (name) team.set(name, new Set([...(team.get(name) ?? []), ...keys.filter((k) => keys.length === 1 || ticked.has(`${i}:${k}`))]));
  }
  return { artists: [...team.keys()], artistServices: Object.fromEntries([...team].map(([name, does]) => [name, keys.filter((k) => does.has(k))])) };
}

export function updateStudio(profile: BusinessProfile, studio: Studio, rawBody: unknown): { errors: FormErrors; studio: Studio } | { studio: Studio } {
  const b = obj(rawBody);
  const errors: FormErrors = {};
  const color = str(b.color, 7);
  const logo = typeof b.logo === 'string' ? b.logo : '';
  const goodLogo = LOGO_RE.test(logo) && logo.length <= LOGO_MAX_CHARS;
  const chosen = Array.isArray(b.services) ? b.services : [];
  const keys = profile.services.map((s) => s.key);
  const next: Studio = {
    ...studio, ...readTeam(keys, b),
    name: str(b.name, 80), legalName: str(b.legalName, 120), cif: cleanDocument(b.cif), authorization: str(b.authorization, 60),
    address: str(b.address, 120), city: str(b.city, 60), phone: str(b.phone, 30), email: str(b.email, 120).toLowerCase(),
    color: HEX_RE.test(color) ? color : studio.color,
    services: keys.filter((k) => chosen.includes(k)), adultsOnly: b.adultsOnly === 'on',
    logo: !logo ? null : goodLogo ? logo : studio.logo,
  };
  if (!next.name) errors.name = 'Escribe el nombre del estudio';
  if (next.cif && !isTaxId(next.cif)) errors.cif = TAX_ID_ERROR;
  if (next.email && !EMAIL_RE.test(next.email)) errors.email = 'Revisa el correo: tiene que ser como nombre@dominio.com';
  if (logo && !goodLogo) errors.logo = 'El logo tiene que ser PNG o JPG y pesar menos de 400 KB';
  if (!next.services.length) errors.services = 'Elige al menos un servicio';
  const idle = next.artists.find((a) => !next.artistServices[a]?.length);
  const orphan = next.artists.length ? offeredServices(profile, next).find((s) => !artistsFor(next, s.key).length) : undefined;
  if (idle) errors.artists = `Marca qué hace ${idle}`;
  else if (orphan) errors.artists = `Nadie hace «${tr(orphan.label, 'es')}». Márcalo en quien lo haga, o quita el servicio`;
  return Object.keys(errors).length ? { errors, studio: next } : { studio: next };
}

export function updateBirthday(profile: BusinessProfile, before: BirthdayConfig, rawBody: unknown): BirthdayConfig {
  const b = obj(rawBody);
  const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => {
    const n = parseInt(String(v), 10);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  };
  // Una traducción a medias no sirve: el correo iría en dos idiomas.
  const translations: Partial<Record<Lang, { subject: string; body: string }>> = {};
  for (const l of profile.languages) {
    if (l === 'es') continue;
    const t = { subject: str(b[`subject_${l}`], 150), body: str(b[`body_${l}`], 2000) };
    if (t.subject && t.body) translations[l] = t;
  }
  return {
    enabled: b.enabled === 'on',
    discount: clamp(b.discount, 1, 100, before.discount),
    validDays: clamp(b.validDays, 1, 730, before.validDays),
    subject: str(b.subject, 150) || before.subject,
    body: str(b.body, 2000) || before.body,
    translations,
  };
}
