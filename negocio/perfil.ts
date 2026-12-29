// Perfil del negocio: lo que cambia de un cliente a otro. Es lo único que se toca para personalizar la plantilla.
// Guía paso a paso: negocio/LEEME.md · Comprobarlo: npm run negocio
import { CONSENT, laser, micropigmentation, piercing, tattoo, THEME } from '../src/catalogue/index.js';
import type { BusinessProfile } from '../src/profile/types.js';

export const perfil: BusinessProfile = {
  id: 'plantilla',

  brand: {
    name: 'ANAX Firma',
    logo: null,
    logoImage: null,
    welcome: {
      title: {
        es: 'Lee, pregunta y firma antes de empezar',
        ca: 'Llegeix, pregunta i signa abans de començar',
      },
      text: {
        es: 'El consentimiento informado de tu estudio, en el móvil o en la tableta del mostrador. Recibirás tu copia por correo.',
        ca: 'El consentiment informat del teu estudi, al mòbil o a la tauleta del taulell. Rebràs la teva còpia per correu.',
      },
    },
    theme: THEME,
  },

  languages: ['es', 'ca'],

  // Cada estudio elige en Ajustes cuáles de estos ofrece.
  services: [tattoo, piercing, micropigmentation, laser],

  consent: CONSENT,

  options: {
    askAddress: false,
    marketing: true,
    images: true,
    supportedAdults: true,
    copyLinkDays: 30,
    kioskIdleSeconds: 180,
  },

  // El visto bueno del asesor: { version: 'la que dice npm run negocio', date: '2027-01-31' }.
  textsReview: null,

  singleStudio: null,
};
