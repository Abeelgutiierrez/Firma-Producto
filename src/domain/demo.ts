// Reconocer los estudios de la demo. Los datos ficticios están en scripts/seed.ts; aquí solo sus direcciones,
// para que producción pueda negarse a arrancar con ellos sin cargar la demo.
import type { Store } from '../storage/store.js';

export const DEMO_SLUGS = ['aguja-fina', 'lumiere-estetica'];

/** Estudios de la demo presentes. Fuera del modo demo, la app no arranca si hay alguno. */
export async function demoStudiosPresent(store: Store): Promise<string[]> {
  return (await store.listStudios()).filter((s) => DEMO_SLUGS.includes(s.slug)).map((s) => s.slug);
}
