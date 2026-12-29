// Textos que lee y firma cada persona (AF-38). Salen del perfil del negocio con los datos del estudio ya puestos.
// El formulario y la copia firmada usan esta misma función: lo que se enseña es lo que se firma.
import { fill, tr } from '../profile/types.js';
import type { BusinessProfile, InfoSection, Lang, ServiceDefinition, Text } from '../profile/types.js';
import type { ServiceKey, Studio, WorkSession } from './types.js';
import { canonicalJson, sha256 } from './util.js';

export interface TextSection {
  clave: string;
  titulo: string;
  texto: string;
}

export interface SignableTexts {
  /** Información del servicio y apartados comunes, en el orden en que se leen. */
  information: TextSection[];
  /** Apartado que solo ve y firma quien tiene menos de 18 años. */
  minors: TextSection;
  declarations: string[];
  read: string;
  privacy: string;
  marketing: string;
  images: string;
}

export function serviceOf(profile: BusinessProfile, key: ServiceKey): ServiceDefinition | null {
  return profile.services.find((s) => s.key === key) ?? null;
}

/**
 * Lo anotado en una sesión, para el panel, que está en castellano. Se guarda en el idioma en que se firmó, porque así
 * sale en el justificante; si el perfil ya no tiene ese dato, se enseña como se guardó.
 */
export function workAnswers(profile: BusinessProfile, service: ServiceKey, fields: WorkSession['fields']): Array<{ label: string; answer: string }> {
  const known = serviceOf(profile, service)?.work.fields ?? [];
  return fields.map((f) => {
    const field = known.find((k) => k.key === f.clave);
    const option = field?.options?.find((o) => Object.values(o.label).includes(f.respuesta));
    return { label: field ? tr(field.label, 'es') : f.pregunta, answer: option ? tr(option.label, 'es') : f.respuesta };
  });
}

/** Servicios que ofrece un estudio, en el orden del perfil. Si solo atiende a mayores de 18, ninguno baja de esa edad. */
export function offeredServices(profile: BusinessProfile, studio: Pick<Studio, 'services' | 'adultsOnly'>): ServiceDefinition[] {
  const own = profile.services.filter((s) => studio.services.includes(s.key));
  return studio.adultsOnly ? own.map((s) => ({ ...s, minAge: Math.max(18, s.minAge) })) : own;
}

/** Quién hace un servicio en el estudio (AF-40): el láser, por ejemplo, solo quien esté formado. */
export function artistsFor(studio: Pick<Studio, 'artists' | 'artistServices'>, key: ServiceKey): string[] {
  return studio.artists.filter((name) => !Object.hasOwn(studio.artistServices, name) || studio.artistServices[name]?.includes(key));
}

/** Nombre de un servicio para los listados. Si el perfil ya no lo tiene, su clave. */
export function serviceLabel(profile: BusinessProfile, key: ServiceKey, lang: Lang = 'es'): string {
  const s = serviceOf(profile, key);
  return s ? tr(s.label, lang) : key;
}

/** Responsable con su NIF y dirección: «Rosa Prueba (00000000T), Carrer Major 1, 08700 Igualada». */
export function holderOf(studio: Studio): string {
  const who = studio.legalName || studio.name;
  return [studio.cif ? `${who} (${studio.cif})` : who, studio.address, studio.city].filter(Boolean).join(', ');
}

/** Dónde escribir al estudio: su correo o, si no hay, el teléfono o la dirección. */
export function contactOf(studio: Studio): string {
  return studio.email || studio.phone || [studio.address, studio.city].filter(Boolean).join(', ') || studio.name;
}

export function signableTexts(profile: BusinessProfile, studio: Studio, service: ServiceDefinition, lang: Lang): SignableTexts {
  const vars = {
    estudio: studio.name, servicio: tr(service.label, lang).toLocaleLowerCase(lang), titular: holderOf(studio),
    contacto: contactOf(studio), edad: String(service.minAge),
  };
  const put = (text: Text): string => fill(tr(text, lang), vars, lang);
  const section = (s: InfoSection): TextSection => ({ clave: s.key, titulo: put(s.title), texto: put(s.body) });
  const { consent } = profile;
  return {
    information: [...service.information, ...consent.sections].map(section),
    minors: section(consent.minors),
    declarations: consent.declarations.map(put),
    read: put(consent.read),
    privacy: put(consent.privacy),
    marketing: put(consent.marketing),
    images: put(consent.images),
  };
}

const versions = new WeakMap<BusinessProfile, string>();

/**
 * Versión de los textos: la huella de todo lo que se puede leer y firmar con este perfil. Cambia sola al tocar
 * una palabra, así que nadie tiene que acordarse de subir un número.
 */
export function textsVersion(profile: BusinessProfile): string {
  let v = versions.get(profile);
  if (!v) {
    const services = profile.services.map((s) => ({
      key: s.key, label: s.label, minAge: s.minAge, health: s.health.map((h) => [h.key, h.label]),
      zone: s.zone.label, description: s.description.label, fields: s.fields, information: s.information,
    }));
    v = `${profile.id}-${sha256(canonicalJson({ services, consent: profile.consent })).slice(0, 12)}`;
    versions.set(profile, v);
  }
  return v;
}
