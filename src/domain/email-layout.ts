// Plantilla común de los correos: el logo o el nombre del estudio, la línea del color de su marca y el texto.
// Los programas de correo no entienden hojas de estilo externas: todo va en atributos style.
import { dict } from '../i18n/index.js';
import { inkFor } from '../profile/color.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import { mailLogo } from './brand.js';
import type { Studio } from './types.js';
import { esc } from './util.js';

export function brandColor(studio: Pick<Studio, 'color'>): string {
  return /^#[0-9a-f]{6}$/i.test(studio.color) ? studio.color : '#1b1d22';
}

export interface EmailLook {
  profile: BusinessProfile;
  studio: Studio;
  baseUrl: string;
  lang: Lang;
}

/** `rows`: filas <tr> de la tabla central, ya escapadas. */
export function brandedEmail(look: EmailLook, subject: string, rows: string): string {
  const { studio } = look;
  const logo = mailLogo(look.profile, studio, look.baseUrl);
  const brand = logo
    ? `<img src="${esc(logo)}" alt="${esc(studio.name)}" height="44" style="display:block;height:44px;width:auto;max-width:220px;border:0;font-size:20px;font-weight:700;color:#1b1d22">`
    : `<span style="font-size:20px;font-weight:700">${esc(studio.name)}</span>`;
  return `<!doctype html><html lang="${look.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#ffffff;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b1d22;font-size:16px;line-height:1.55">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;text-align:left">
<tr><td style="padding:0 0 16px;border-bottom:3px solid ${brandColor(studio)}">${brand}</td></tr>
${rows}
<tr><td style="padding:22px 0 0;font-size:14px;color:#585d66">${esc([studio.name, studio.address, studio.city].filter(Boolean).join(', '))}<br>
<a href="${esc(`${look.baseUrl}/s/${studio.slug}/privacidad?lang=${look.lang}`)}" style="color:#585d66">${esc(dict(look.lang).legal.privacy)}</a></td></tr>
</table></td></tr></table></body></html>`;
}

export const mailTitle = (text: string): string => `<tr><td style="padding:28px 0 6px;font-size:24px;font-weight:700;line-height:1.25">${esc(text)}</td></tr>`;
export const mailText = (html: string): string => `<tr><td style="padding:8px 0">${html}</td></tr>`;
export const mailSmall = (html: string): string => `<tr><td style="padding:18px 0 0;font-size:14px;color:#585d66">${html}</td></tr>`;

export function mailButton(studio: Pick<Studio, 'color'>, label: string, url: string): string {
  const color = brandColor(studio);
  return `<tr><td style="padding:14px 0 10px"><a href="${esc(url)}" style="display:inline-block;background:${color};color:${inkFor(color)};text-decoration:none;font-weight:700;padding:13px 24px;border-radius:6px">${esc(label)}</a></td></tr>`;
}

/** Lo que se guarda en la bandeja del panel en lugar del botón: el enlace es personal y no debe quedar ahí. */
export const mailButtonStored = (label: string): string => `<tr><td style="padding:14px 0 10px"><span style="display:inline-block;border:1px dashed #8a8f98;color:#585d66;padding:12px 22px;border-radius:6px">${esc(label)} (enlace personal, no se guarda aquí)</span></td></tr>`;
