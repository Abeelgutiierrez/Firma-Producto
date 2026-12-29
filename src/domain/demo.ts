// Reconocer los estudios de la demo. Los datos ficticios están en scripts/seed.ts; aquí solo cómo distinguirlos,
// para que producción pueda negarse a arrancar con ellos sin cargar la demo.
import type { Store } from '../storage/store.js';
import type { Studio } from './types.js';

/** Los estudios de la demo llevan esta marca en su id: su dirección puede ser la misma que la del negocio real. */
export const DEMO_ID = 'st_demo';
/** Cuenta de la demo para el área de ANAX. */
export const DEMO_ANAX = 'equipo@anax.example';
/** Direcciones de los que se cargaron antes de la versión 1.0, sin la marca. */
const OLD_SLUGS = ['aguja-fina', 'lumiere-estetica'];

export const isDemoStudio = (s: Pick<Studio, 'id' | 'slug'>): boolean => s.id.startsWith(DEMO_ID) || OLD_SLUGS.includes(s.slug);

/** Estudios de la demo presentes. Fuera del modo demo, la app no arranca si hay alguno. */
export async function demoStudiosPresent(store: Store): Promise<string[]> {
  const anax = await store.anaxUserByEmail(DEMO_ANAX);
  return [...(await store.listStudios()).filter(isDemoStudio).map((s) => s.slug), ...(anax ? [DEMO_ANAX] : [])];
}
