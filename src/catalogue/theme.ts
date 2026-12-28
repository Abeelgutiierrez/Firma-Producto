// Aspecto de la plantilla. Un negocio lo cambia entero o por partes: theme: { ...THEME, colors: { ...THEME.colors, accent: '#…' } }.
import type { FontFamily, Theme } from '../profile/types.js';

/**
 * Atkinson Hyperlegible Next, del Braille Institute (licencia OFL, en public/fuentes/): pensada para que no se
 * confundan 0 y O, ni 1, l e I. Aquí importa: por la pantalla pasan documentos de identidad y números de lote.
 */
export const ATKINSON: FontFamily = {
  name: 'Atkinson Hyperlegible Next',
  files: [
    {
      src: '/static/fuentes/atkinson-hyperlegible-next-latin-wght-normal.woff2', weight: '200 800',
      unicodeRange: 'U+20-7E, U+A0-AC, U+AE-B4, U+B6-FF, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+2009, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2039-203A, U+2044, U+20AC, U+2122, U+2212, U+2215',
    },
    {
      src: '/static/fuentes/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2', weight: '200 800',
      unicodeRange: 'U+100-107, U+10A-113, U+116-11B, U+11E-123, U+126-127, U+12A-12B, U+12E-130, U+132-133, U+136-137, U+139-13E, U+141-148, U+150-151, U+154-155, U+158-15B, U+15E-165, U+16A-16B, U+16E-17E, U+192, U+218-21B, U+237, U+1E80-1E85, U+1E9E, U+1EF2-1EF3',
    },
  ],
  fallback: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
};

/** Papel blanco, tinta y un solo color: el violeta del papel de calco con el que se pasa el dibujo a la piel. */
export const THEME: Theme = {
  colors: { paper: '#ffffff', surface: '#f3f4f2', ink: '#1b1d22', soft: '#585d66', line: '#d6d9d4', accent: '#4a3aa7' },
  fonts: { text: ATKINSON, display: ATKINSON },
  displayWeight: 700,
  displayTracking: '-0.018em',
  corner: '6px',
  stroke: 'recta',
};
