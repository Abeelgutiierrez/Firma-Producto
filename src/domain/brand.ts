// Marca de cada estudio: la que sube en Ajustes o, si la instalación es de un solo estudio, la de negocio/marca/.
import fs from 'node:fs';
import path from 'node:path';
import type { BusinessProfile } from '../profile/types.js';
import type { Studio } from './types.js';

export interface Logo {
  type: 'png' | 'jpg';
  bytes: Buffer;
}

/** ¿La marca del perfil es la de este estudio? Con varios estudios, la del perfil es la de la plataforma. */
const ownBrand = (profile: BusinessProfile, studio: Studio): boolean => profile.singleStudio === studio.slug;

const brandFile = (file: string | null | undefined): string | null => (file ? `/marca/${encodeURI(file)}` : null);

/** Dirección del logo para la web (admite SVG), o null: se escribe el nombre. */
export function webLogo(profile: BusinessProfile, studio: Studio): string | null {
  if (studio.logo) return `/s/${studio.slug}/logo`;
  return ownBrand(profile, studio) ? brandFile(profile.brand.logo) : null;
}

/**
 * El logo de la cabecera pública. El que sube el estudio se hizo para fondo claro (`plate`): si la cabecera lleva
 * otro color, va sobre una placa clara. Sin estudio, el de la plataforma.
 */
export function headerLogo(profile: BusinessProfile, studio: Studio | null): { src: string; plate: boolean } | null {
  const { logo, logoHeader, theme } = profile.brand;
  if (studio?.logo) return { src: `/s/${studio.slug}/logo`, plate: Boolean(theme.header) };
  const src = !studio || ownBrand(profile, studio) ? brandFile((theme.header && logoHeader) ?? logo) : null;
  return src ? { src, plate: false } : null;
}

/** Logo en PNG o JPG para el PDF y los correos. */
export function printLogo(profile: BusinessProfile, studio: Studio, brandDir: string): Logo | null {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(studio.logo ?? '');
  if (m?.[1] && m[2]) return { type: m[1].toLowerCase() === 'png' ? 'png' : 'jpg', bytes: Buffer.from(m[2], 'base64') };
  const file = ownBrand(profile, studio) ? profile.brand.logoImage : null;
  if (!file) return null;
  const full = path.join(brandDir, file);
  return fs.existsSync(full) ? { type: path.extname(file).toLowerCase() === '.png' ? 'png' : 'jpg', bytes: fs.readFileSync(full) } : null;
}

/**
 * Dirección completa del logo para los correos: los programas de correo no enseñan imágenes incrustadas ni SVG.
 * null: se escribe el nombre.
 */
export function mailLogo(profile: BusinessProfile, studio: Studio, baseUrl: string): string | null {
  if (studio.logo) return `${baseUrl}/s/${studio.slug}/logo`;
  return ownBrand(profile, studio) && profile.brand.logoImage ? `${baseUrl}/marca/${encodeURI(profile.brand.logoImage)}` : null;
}
