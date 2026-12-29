// Aspecto de la plantilla: el de ANAX. Un negocio cambia solo detalles: theme: { ...THEME, colors: { ...THEME.colors, accent: '#…' } }.
import type { FontFamily, Theme } from '../profile/types.js';

const LATIN = 'U+20-7E, U+A0-FF, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2039-203A, U+20AC, U+2122, U+2212';
const LATIN_EXT = 'U+100-130, U+132-151, U+154-17E, U+218-21B, U+237, U+1E80-1E85, U+1E9E, U+1EF2-1EF3';
const SYSTEM = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Las dos letras de ANAX, con licencia OFL, en public/fuentes/. */
const family = (name: string, file: string, weight: string): FontFamily => ({
  name, fallback: SYSTEM,
  files: [
    { src: `/static/fuentes/${file}-latin-wght-normal.woff2`, weight, unicodeRange: LATIN },
    { src: `/static/fuentes/${file}-latin-ext-wght-normal.woff2`, weight, unicodeRange: LATIN_EXT },
  ],
});
export const UNBOUNDED = family('Unbounded', 'unbounded', '200 900');
export const INSTRUMENT_SANS = family('Instrument Sans', 'instrument-sans', '400 700');

/** Negro, blanco y gris azulado, con el azul de la X de ANAX. */
export const THEME: Theme = {
  colors: { paper: '#f0f1f5', surface: '#ffffff', ink: '#0b0b0d', soft: '#4d515b', line: '#dcdfe5', brand: '#0b0b0d', accent: '#2e7bff' },
  fonts: { text: INSTRUMENT_SANS, display: UNBOUNDED },
  displayWeight: 700,
  displayTracking: '-0.02em',
  corner: '14px',
};
