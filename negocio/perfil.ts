// Rossé Tattoo Studio, en Igualada. Qué es de su marca y qué falta por confirmar: negocio/ENTREGA.md.
import { ATKINSON, CONSENT, laser, micropigmentation, piercing, tattoo } from '../src/catalogue/index.js';
import type { BusinessProfile, FontFamily, Theme } from '../src/profile/types.js';

/** Fina y muy contrastada, como la del logo. Licencia OFL: negocio/marca/LICENCIA-italiana.txt. */
const ITALIANA: FontFamily = {
  name: 'Italiana',
  files: [{ src: 'italiana-regular.woff2', weight: '400' }],
  fallback: 'Didot, "Bodoni MT", "Times New Roman", serif',
};

/** Las paredes del local y la tira de luz que las recorre. Debajo, el papel y la tinta del logo. */
const LOCAL: Theme = {
  colors: { paper: '#ede8e4', surface: '#e2dbd5', ink: '#191411', soft: '#5e554e', line: '#cdc3bb', accent: '#775a20' },
  header: { paper: '#4f4a46', ink: '#f4efe9', soft: '#cfc6bd', accent: '#fff1cf', glow: '#ffc873' },
  fonts: { text: ATKINSON, display: ITALIANA },
  displayWeight: 400,
  displayTracking: '-0.01em',
  displayStroke: '0.5px',
  corner: '3px',
  stroke: 'onda',
};

export const perfil: BusinessProfile = {
  id: 'rosse',
  brand: {
    name: 'Rossé Tattoo Studio',
    // Hasta tener el logo original, el nombre escrito con su letra: en la web, como texto; en los PDF y los correos, esta imagen.
    logo: null,
    logoImage: 'nombre.png',
    welcome: {
      // La frase de la pared del estudio.
      title: { es: 'Tu piel,\ntu historia.', ca: 'La teva pell,\nla teva història.' },
      text: {
        es: 'Antes de empezar, lee el consentimiento, pregunta lo que quieras y firma. Después te enviaremos tu copia por correo.',
        ca: 'Abans de començar, llegeix el consentiment, pregunta el que vulguis i signa. Després t’enviarem la teva còpia per correu.',
      },
    },
    theme: LOCAL,
  },
  languages: ['es', 'ca'],
  services: [tattoo, micropigmentation, laser, piercing],
  consent: CONSENT,
  options: { askAddress: false, marketing: true, images: true, supportedAdults: true, copyLinkDays: 30, kioskIdleSeconds: 180 },
  // El visto bueno del asesor: { version: 'la que dice npm run negocio', date: '2027-01-31' }.
  textsReview: null,

  singleStudio: 'rosse',
};
