// Perfil de las pruebas (AF-37): un negocio inventado, mínimo y completo, en castellano y catalán.
// No usa el catálogo ni negocio/: así, al personalizar un negocio, estas pruebas siguen valiendo sin tocarlas.
// El perfil de verdad se comprueba aparte, en test/e2e/negocio.test.ts.
import { REQUIRED_SECTIONS } from '../src/profile/check.js';
import type { BusinessProfile, FontFamily, HealthQuestion, InfoSection, ServiceDefinition, Text } from '../src/profile/types.js';

/** Texto en los dos idiomas. El catalán lleva una marca para distinguirlo en las pruebas. */
const t = (es: string, ca = `${es} [ca]`): Text => ({ es, ca });

const information = (service: string): InfoSection[] => Object.keys(REQUIRED_SECTIONS).map((key) => ({
  key,
  title: t(`Apartado «${key}»`, `Apartat «${key}»`),
  body: t(`Texto de prueba de ${key} para ${service} en {estudio}.\n\n- Primer punto\n- Segundo punto`, `Text de prova de ${key} per a ${service} a {estudio}.\n\n- Primer punt\n- Segon punt`),
}));

const allergies: HealthQuestion = {
  key: 'alergias', level: 'revisar', label: t('¿Tienes alguna alergia?', 'Tens alguna al·lèrgia?'), staffNote: 'Aviso de prueba para el equipo: mira el material.',
};

const tattoo: ServiceDefinition = {
  key: 'tatuaje', label: t('Tatuaje', 'Tatuatge'), summary: t('Un dibujo de prueba', 'Un dibuix de prova'), minAge: 14,
  health: [
    allergies,
    { key: 'medicacion', level: 'revisar', label: t('¿Tomas alguna medicación?', 'Prens alguna medicació?') },
    { key: 'diabetes', level: 'informe', label: t('¿Tienes diabetes?', 'Tens diabetis?') },
  ],
  zone: { label: t('¿En qué zona?', 'A quina zona?'), hint: t('Antebrazo', 'Avantbraç') },
  description: { label: t('¿Qué te vas a hacer?', 'Què et faràs?'), hint: t('Una línea', 'Una línia'), required: true },
  fields: [
    { key: 'tamano', type: 'opciones', required: true, label: t('Tamaño', 'Mida'), options: [{ value: 'pequeno', label: t('Pequeño', 'Petit') }, { value: 'grande', label: t('Grande', 'Gran') }] },
    { key: 'referencia', type: 'texto', label: t('Referencia', 'Referència'), help: t('Si la sabes', 'Si la saps') },
  ],
  information: information('tatuaje'),
  staffChecks: [{ key: 'dibujo', label: 'El dibujo de prueba está decidido.' }],
  work: {
    products: {
      title: t('Tintas utilizadas', 'Tintes utilitzades'), required: true,
      columns: { brand: t('Marca', 'Marca'), name: t('Color', 'Color'), lot: t('Lote', 'Lot'), expiry: t('Caducidad', 'Caducitat'), registration: t('Registro', 'Registre') },
    },
    fields: [{ key: 'agujas', type: 'texto', label: t('Agujas', 'Agulles') }],
  },
};

const piercing: ServiceDefinition = {
  key: 'piercing', label: t('Piercing', 'Pírcing'), summary: t('Una perforación de prueba', 'Una perforació de prova'), minAge: 0,
  health: [allergies],
  zone: { label: t('¿Dónde?', 'On?'), hint: t('Lóbulo', 'Lòbul') },
  description: { label: t('¿Qué joya?', 'Quina joia?'), hint: t('Aro', 'Arracada'), required: false },
  fields: [],
  information: information('piercing'),
  staffChecks: [],
  work: {
    products: { title: t('Joya colocada', 'Joia col·locada'), required: true, columns: { brand: t('Marca', 'Marca'), name: t('Joya', 'Joia'), lot: t('Lote', 'Lot') } },
    fields: [],
  },
};

/** Sin productos, solo para mayores de edad y con datos obligatorios de cada sesión. */
const laser: ServiceDefinition = {
  key: 'laser', label: t('Láser', 'Làser'), summary: t('Un láser de prueba', 'Un làser de prova'), minAge: 18,
  health: [{ key: 'fotosensible', level: 'informe', label: t('¿Tomas algo que dé sensibilidad a la luz?', 'Prens res que doni sensibilitat a la llum?') }],
  zone: { label: t('¿Qué zona?', 'Quina zona?'), hint: t('Tobillo', 'Turmell') },
  description: { label: t('¿Qué quieres quitar?', 'Què vols treure?'), hint: t('Un dibujo', 'Un dibuix'), required: true },
  fields: [{ key: 'antiguedad', type: 'texto', required: true, label: t('¿Cuántos años tiene?', 'Quants anys té?') }],
  information: information('láser'),
  staffChecks: [{ key: 'gafas', label: 'Las gafas de protección están puestas.' }],
  work: {
    products: null,
    fields: [
      { key: 'aparato', type: 'texto', required: true, label: t('Aparato', 'Aparell') },
      { key: 'modo', type: 'opciones', required: true, label: t('Modo', 'Mode'), options: [{ value: 'suave', label: t('Suave', 'Suau') }, { value: 'fuerte', label: t('Fuerte', 'Fort') }] },
    ],
  },
};

const letter: FontFamily = { name: 'Letra de Prueba', files: [], fallback: 'system-ui, sans-serif' };

export const TEST_PROFILE: BusinessProfile = {
  id: 'prueba',
  brand: {
    name: 'Firma de Prueba', logo: null, logoImage: null,
    welcome: { title: t('Portada de prueba', 'Portada de prova'), text: t('Texto de la portada de prueba.', 'Text de la portada de prova.') },
    theme: {
      colors: { paper: '#ffffff', surface: '#f2f2f2', ink: '#111122', soft: '#555566', line: '#cccccc', brand: '#223355', accent: '#334499' },
      fonts: { text: letter, display: letter }, displayWeight: 700, displayTracking: '0', corner: '4px',
    },
  },
  languages: ['es', 'ca'],
  services: [tattoo, piercing, laser],
  consent: {
    declarations: [
      t('He leído la información sobre {servicio}.', 'He llegit la informació sobre {servicio}.'),
      t('Autorizo a {estudio} a hacerme el servicio.', 'Autoritzo {estudio} a fer-me el servei.'),
    ],
    read: t('Confirmo las frases anteriores.', 'Confirmo les frases anteriors.'),
    privacy: t('Consiento que {estudio} trate mis datos de salud.', 'Consento que {estudio} tracti les meves dades de salut.'),
    marketing: t('Quiero recibir promociones de {estudio}.', 'Vull rebre promocions de {estudio}.'),
    images: t('Permito a {estudio} publicar fotos del trabajo.', 'Permeto a {estudio} publicar fotos de la feina.'),
    sections: [{ key: 'proteccion_datos', title: t('Tus datos', 'Les teves dades'), body: t('El responsable es {titular}. Escribe a {contacto}.', 'El responsable és {titular}. Escriu a {contacto}.') }],
    minors: { key: 'menores', title: t('Si tienes menos de 18 años', 'Si tens menys de 18 anys'), body: t('Tiene que firmar también quien te represente.', 'També ha de signar qui et representi.') },
  },
  options: { askAddress: false, marketing: true, images: true, supportedAdults: true, copyLinkDays: 30, kioskIdleSeconds: 180 },
  textsReview: null,
  singleStudio: null,
};
