// Perfil con el que arranca esta instalación. Solo lo usan el servidor y los comandos: el resto del código recibe
// el perfil como parámetro, así las pruebas de la plantilla no dependen del negocio que haya en negocio/.
import { perfil } from '../../negocio/perfil.js';
import { assertProfile } from './check.js';
import type { BusinessProfile } from './types.js';

export function activeProfile(brandDir: string): BusinessProfile {
  return assertProfile(perfil, brandDir);
}
