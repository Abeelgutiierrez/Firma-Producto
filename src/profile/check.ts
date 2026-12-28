// Revisión de un perfil de negocio (AF-37). Los errores impiden arrancar; los avisos se muestran con `npm run negocio`.
import fs from 'node:fs';
import path from 'node:path';
import { contrast, HEX_RE } from './color.js';
import { LANGS, PRODUCT_COLUMNS } from './types.js';
import type { BusinessProfile, Field, InfoSection, ServiceDefinition, Text } from './types.js';
import { parseDay } from '../domain/util.js';

export interface ProfileReport {
  errors: string[];
  warnings: string[];
}

const KEY_RE = /^[a-z][a-z0-9_-]{1,39}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Lo que exige el art. 5.2 del Decret 90/2008 y el anexo 1.g, apartado a apartado. */
export const REQUIRED_SECTIONS: Record<string, string> = {
  que_es: 'la práctica (art. 5.2.a)', antes: 'las recomendaciones previas (art. 5.2.b)', riesgos: 'los riesgos (art. 5.2.c)',
  cuidados: 'los cuidados posteriores (art. 5.2.d)', reversible: 'si es reversible (art. 5.2.e)',
  indicaciones: 'las indicaciones y contraindicaciones (art. 5.2.f)', materiales: 'los productos y materiales (art. 5.2.g)',
  medico: 'cuándo consultar a un médico (anexo 1.g)',
};
const PLACEHOLDERS = new Set(['estudio', 'servicio', 'titular', 'contacto', 'edad']);

export function checkProfile(profile: BusinessProfile, brandDir: string): ProfileReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { brand, languages, services, consent, options, textsReview } = profile;

  if (!KEY_RE.test(profile.id)) errors.push(`id: «${profile.id}» solo admite minúsculas, números y guiones.`);
  if (!languages.length) errors.push('languages: hace falta al menos un idioma.');
  for (const l of languages) if (!LANGS.includes(l)) errors.push(`languages: «${l}» no está traducido (hay ${LANGS.join(', ')}).`);
  if (new Set(languages).size !== languages.length) errors.push('languages: hay un idioma repetido.');

  const text = (where: string, t: Text): void => {
    for (const lang of new Set(['es' as const, ...languages])) {
      const value = t[lang];
      if (!value?.trim()) errors.push(`${where}: falta el texto en «${lang}».`);
      for (const m of (value ?? '').matchAll(/\{(\w*)\}/g)) {
        if (!PLACEHOLDERS.has(m[1] as string)) errors.push(`${where}: «${m[0]}» no se puede rellenar (vale ${[...PLACEHOLDERS].map((p) => `{${p}}`).join(', ')}).`);
      }
    }
  };
  const unique = (where: string, keys: string[]): void => {
    for (const k of keys) if (!KEY_RE.test(k)) errors.push(`${where}: la clave «${k}» solo admite minúsculas, números y guiones.`);
    const repeated = keys.filter((k, i) => keys.indexOf(k) !== i);
    if (repeated.length) errors.push(`${where}: clave repetida (${[...new Set(repeated)].join(', ')}).`);
  };
  const sections = (where: string, list: InfoSection[]): void => {
    unique(where, list.map((s) => s.key));
    for (const s of list) { text(`${where} › ${s.key} › título`, s.title); text(`${where} › ${s.key} › texto`, s.body); }
  };
  const fields = (where: string, list: Field[]): void => {
    unique(where, list.map((f) => f.key));
    for (const f of list) {
      text(`${where} › ${f.key}`, f.label);
      if (f.help) text(`${where} › ${f.key} › ayuda`, f.help);
      if (f.type !== 'opciones') continue;
      if ((f.options?.length ?? 0) < 2) errors.push(`${where} › ${f.key}: un campo de opciones necesita al menos dos.`);
      const values = (f.options ?? []).map((o) => o.value);
      if (new Set(values).size !== values.length) errors.push(`${where} › ${f.key}: hay opciones repetidas.`);
      for (const o of f.options ?? []) text(`${where} › ${f.key} › ${o.value}`, o.label);
    }
  };

  // --- Servicios
  if (!services.length) errors.push('services: hace falta al menos un servicio.');
  unique('services', services.map((s) => s.key));
  for (const s of services) service(s);
  function service(s: ServiceDefinition): void {
    const w = `servicio ${s.key}`;
    text(`${w} › nombre`, s.label);
    text(`${w} › resumen`, s.summary);
    text(`${w} › zona`, s.zone.label);
    text(`${w} › zona › ejemplo`, s.zone.hint);
    text(`${w} › descripción`, s.description.label);
    text(`${w} › descripción › ejemplo`, s.description.hint);
    if (!Number.isInteger(s.minAge) || s.minAge < 0 || s.minAge > 99) errors.push(`${w}: la edad mínima tiene que ser un número entre 0 y 99.`);
    if (s.key.startsWith('laser') && s.minAge < 18) errors.push(`${w}: el láser no se puede ofrecer a menores de 18 años (Reglamento (UE) 2022/2346, anexo VI).`);
    unique(`${w} › salud`, s.health.map((h) => h.key));
    if (!s.health.length) errors.push(`${w}: hace falta al menos una pregunta de salud.`);
    for (const h of s.health) text(`${w} › salud › ${h.key}`, h.label);
    fields(`${w} › campos`, s.fields);
    sections(`${w} › información`, s.information);
    for (const [key, what] of Object.entries(REQUIRED_SECTIONS)) {
      if (!s.information.some((x) => x.key === key)) errors.push(`${w} › información: falta el apartado «${key}», ${what} del Decret 90/2008.`);
    }
    unique(`${w} › comprobaciones`, s.staffChecks.map((c) => c.key));
    fields(`${w} › registro`, s.work.fields);
    if (s.work.products) {
      text(`${w} › productos`, s.work.products.title);
      const columns = Object.entries(s.work.products.columns);
      if (!columns.length) errors.push(`${w} › productos: hace falta al menos una columna.`);
      for (const [c, label] of columns) {
        if (!(PRODUCT_COLUMNS as readonly string[]).includes(c)) errors.push(`${w} › productos: no existe la columna «${c}».`);
        text(`${w} › productos › ${c}`, label);
      }
    } else if (!s.work.fields.some((f) => f.required)) {
      warnings.push(`${w}: no se anota ningún producto ni dato obligatorio al terminar.`);
    }
  }

  // --- Textos que se firman
  if (!consent.declarations.length) errors.push('consent › declarations: hace falta al menos una.');
  consent.declarations.forEach((d, i) => { text(`consent › declaración ${i + 1}`, d); });
  text('consent › read', consent.read);
  text('consent › privacy', consent.privacy);
  text('consent › marketing', consent.marketing);
  text('consent › images', consent.images);
  sections('consent › apartados', consent.sections);
  sections('consent › menores', [consent.minors]);
  for (const s of services) for (const x of consent.sections) if (s.information.some((y) => y.key === x.key)) errors.push(`servicio ${s.key}: el apartado «${x.key}» ya es común a todos.`);

  // --- Marca
  if (!brand.name.trim()) errors.push('brand › name: falta el nombre.');
  text('brand › welcome › título', brand.welcome.title);
  text('brand › welcome › texto', brand.welcome.text);
  if (brand.welcome.image) text('brand › welcome › imagen', brand.welcome.image.alt);
  const file = (where: string, rel: string | null | undefined, exts: string[], maxKb: number): void => {
    if (!rel) return;
    const full = path.resolve(brandDir, rel);
    const stat = full.startsWith(path.resolve(brandDir) + path.sep) ? fs.statSync(full, { throwIfNoEntry: false }) : undefined;
    if (!exts.includes(path.extname(rel).toLowerCase())) errors.push(`${where}: «${rel}» tiene que ser ${exts.join(' o ')}.`);
    if (!stat?.isFile()) errors.push(`${where}: no existe negocio/marca/${rel}.`);
    else if (stat.size > maxKb * 1024) warnings.push(`${where}: «${rel}» pesa ${Math.round(stat.size / 1024)} KB (mejor menos de ${maxKb}).`);
  };
  file('brand › logo', brand.logo, ['.svg', '.png'], 200);
  file('brand › logoHeader', brand.logoHeader, ['.svg', '.png'], 200);
  file('brand › logoImage', brand.logoImage, ['.png', '.jpg', '.jpeg'], 200);
  if (brand.logo && !brand.logoImage) warnings.push('brand › logoImage: sin un PNG o JPG, los correos y el PDF llevarán el nombre escrito.');
  file('brand › welcome › imagen', brand.welcome.image?.src, ['.webp', '.jpg', '.jpeg', '.png', '.svg'], 400);
  const { colors, fonts, header } = brand.theme;
  type Pair = [name: string, text: string, background: string, min: number];
  const palette = (where: string, list: object, pairs: Pair[]): boolean => {
    const bad = Object.entries(list as Record<string, string | undefined>).filter(([, v]) => v !== undefined && !HEX_RE.test(v));
    for (const [k, v] of bad) errors.push(`${where} › ${k}: «${v}» tiene que ser un color como #1f1f24.`);
    if (bad.length) return false;
    for (const [name, text, background, min] of pairs) {
      const c = contrast(text, background);
      if (c < min) errors.push(`${where}: el ${name} tiene contraste ${c.toFixed(1)}:1 y necesita ${min}:1.`);
    }
    return true;
  };
  if (palette('theme › colors', colors, [
    ['texto sobre el fondo', colors.ink, colors.paper, 7], ['texto sobre los campos', colors.ink, colors.surface, 7],
    ['texto secundario sobre el fondo', colors.soft, colors.paper, 4.5], ['texto secundario sobre los campos', colors.soft, colors.surface, 4.5],
  ]) && contrast(colors.accent, colors.paper) < 3) warnings.push('theme › colors › accent: apenas se distingue del fondo; en los textos se oscurece solo.');
  if (header) {
    if (palette('theme › header', header, [['texto', header.ink, header.paper, 7], ['texto secundario', header.soft, header.paper, 4.5]])
      && contrast(header.accent, header.paper) < 3) warnings.push('theme › header › accent: la línea apenas se distingue del fondo.');
    if (brand.logo && !brand.logoHeader) warnings.push('brand › logoHeader: comprueba que el logo se lee sobre el color de la cabecera o pon aquí otra versión.');
  }
  for (const f of new Set([fonts.text, fonts.display])) for (const x of f.files) if (!x.src.startsWith('/static/')) file(`theme › fonts › ${f.name}`, x.src, ['.woff2'], 120);

  // --- Visto bueno del asesor y opciones
  if (textsReview && !(textsReview.version && parseDay(textsReview.date))) errors.push('textsReview: hacen falta la versión revisada y la fecha, como 2027-01-31.');
  if (!(options.copyLinkDays >= 1 && options.copyLinkDays <= 90)) errors.push('options › copyLinkDays: entre 1 y 90 días.');
  if (!(options.kioskIdleSeconds >= 60 && options.kioskIdleSeconds <= 1800)) errors.push('options › kioskIdleSeconds: entre 60 y 1800 segundos.');
  if (profile.singleStudio !== null && !SLUG_RE.test(profile.singleStudio)) errors.push(`singleStudio: «${profile.singleStudio}» solo admite minúsculas, números y guiones.`);
  return { errors, warnings };
}

/** Falla con la lista completa si el perfil tiene errores: mejor no arrancar que hacer firmar un texto incompleto. */
export function assertProfile(profile: BusinessProfile, brandDir: string): BusinessProfile {
  const { errors } = checkProfile(profile, brandDir);
  if (errors.length) throw new Error(`El perfil del negocio (negocio/perfil.ts) tiene ${errors.length} error(es):\n  - ${errors.join('\n  - ')}`);
  return profile;
}
