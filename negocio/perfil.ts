// Rossé Tattoo Studio, en Igualada. Qué es de su marca y qué falta por confirmar: negocio/ENTREGA.md.
import { CONSENT, laser, micropigmentation, piercing, tattoo, THEME } from '../src/catalogue/index.js';
import type { BusinessProfile } from '../src/profile/types.js';

export const perfil: BusinessProfile = {
  id: 'rosse',
  brand: {
    name: 'Rossé Tattoo Studio',
    // Hasta tener su logo original, el nombre escrito.
    logo: null,
    logoImage: null,
    welcome: {
      // La frase de la pared del estudio.
      title: { es: 'Tu piel,\ntu historia.', ca: 'La teva pell,\nla teva història.' },
      text: {
        es: 'Antes de empezar, lee el consentimiento, pregunta lo que quieras y firma. Después te enviaremos tu copia por correo.',
        ca: 'Abans de començar, llegeix el consentiment, pregunta el que vulguis i signa. Després t’enviarem la teva còpia per correu.',
      },
    },
    // El aspecto de ANAX con sus detalles: el topo de las paredes del local, oscurecido, y el dorado de su tira de luz.
    theme: { ...THEME, colors: { ...THEME.colors, brand: '#3a332e', accent: '#8a6a2f' } },
  },
  languages: ['es', 'ca'],
  services: [tattoo, micropigmentation, laser, piercing],
  consent: CONSENT,
  options: { askAddress: false, marketing: true, images: true, supportedAdults: true, copyLinkDays: 30, kioskIdleSeconds: 180 },
  // El visto bueno del asesor: { version: 'la que dice npm run negocio', date: '2027-01-31' }.
  textsReview: null,

  singleStudio: 'rosse',
};
