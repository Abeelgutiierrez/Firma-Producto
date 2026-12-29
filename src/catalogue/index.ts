// Catálogo de la plantilla: servicios y textos listos para usar en negocio/perfil.ts.
import type { HealthQuestion, InfoSection, ServiceDefinition, Text } from '../profile/types.js';

export { CONSENT } from './common.js';
export { HEALTH, pick } from './health.js';
export { laser } from './services/laser.js';
export { micropigmentation } from './services/micropigmentation.js';
export { piercing } from './services/piercing.js';
export { tattoo } from './services/tattoo.js';
export { INSTRUMENT_SANS, THEME, UNBOUNDED } from './theme.js';

/** Cambios sobre un servicio del catálogo. Lo que no se indique se queda como está. */
export interface ServiceChanges extends Partial<Omit<ServiceDefinition, 'key' | 'information' | 'health'>> {
  /** Sustituye el texto de un apartado (por su clave), o lo quita con null. */
  information?: Record<string, { title?: Text; body?: Text } | null>;
  /** Apartados nuevos, antes de «medico». */
  addInformation?: InfoSection[];
  /** Preguntas de salud que se quitan, por su clave. */
  removeHealth?: string[];
  /** Preguntas de salud nuevas, al final. */
  addHealth?: HealthQuestion[];
}

/** Servicio del catálogo con cambios del negocio: `customize(tattoo, { minAge: 18 })`. */
export function customize(base: ServiceDefinition, changes: ServiceChanges): ServiceDefinition {
  const { information = {}, addInformation = [], removeHealth = [], addHealth = [], ...rest } = changes;
  for (const key of Object.keys(information)) {
    if (!base.information.some((s) => s.key === key)) throw new Error(`${base.key}: no hay ningún apartado «${key}» en la información.`);
  }
  for (const key of removeHealth) {
    if (!base.health.some((h) => h.key === key)) throw new Error(`${base.key}: no hay ninguna pregunta de salud «${key}».`);
  }
  const sections = base.information
    .filter((s) => information[s.key] !== null)
    .map((s) => ({ ...s, ...(information[s.key] ?? {}) }));
  const at = sections.findIndex((s) => s.key === 'medico');
  sections.splice(at === -1 ? sections.length : at, 0, ...addInformation);
  return {
    ...base, ...rest,
    information: sections,
    health: [...base.health.filter((h) => !removeHealth.includes(h.key)), ...addHealth],
  };
}
