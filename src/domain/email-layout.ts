// Plantilla común de los correos: cabecera del color de la marca con el nombre o el logo del estudio, el texto en una tarjeta y ANAX al pie.
// Los colores salen del perfil del negocio. Los programas de correo no entienden hojas de estilo externas ni
// variables: todo va en atributos style.
import { dict } from '../i18n/index.js';
import { HEX_RE, inkFor } from '../profile/color.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import { mailLogo } from './brand.js';
import type { Studio } from './types.js';
import { esc } from './util.js';

export interface EmailLook {
  profile: BusinessProfile;
  studio: Studio;
  baseUrl: string;
  lang: Lang;
}

type Brand = Pick<EmailLook, 'profile' | 'studio'>;

/** El color del estudio, con su tinta, y los del perfil. */
export function mailColors({ profile, studio }: Brand): { brand: string; brandInk: string; ink: string; soft: string; paper: string } {
  const { ink, soft, paper, brand: fallback } = profile.brand.theme.colors;
  const brand = HEX_RE.test(studio.color) ? studio.color : fallback;
  return { brand, brandInk: inkFor(brand), ink, soft, paper };
}

/** `rows`: filas <tr> de la tabla central, ya escapadas. */
export function brandedEmail(look: EmailLook, subject: string, rows: string): string {
  const { studio } = look;
  const c = mailColors(look);
  const logo = mailLogo(look.profile, studio, look.baseUrl);
  // Cabe en 200 × 44 sin deformarse, sea alto o apaisado. Outlook solo entiende el atributo height. Sobre una placa
  // blanca, porque los logos se hacen para fondo claro.
  const brand = logo
    ? `<span style="display:inline-block;background:#ffffff;border-radius:10px;padding:8px 14px"><img src="${esc(logo)}" alt="${esc(studio.name)}" height="44" style="display:block;width:auto;height:auto;max-width:200px;max-height:44px;border:0;font-size:20px;font-weight:700;color:#0b0b0d"></span>`
    : `<span style="font-size:21px;font-weight:700;color:${c.brandInk}">${esc(studio.name)}</span>`;
  return `<!doctype html><html lang="${look.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;background:${c.paper};font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${c.ink};font-size:16px;line-height:1.55">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.paper}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;text-align:left">
<tr><td align="center" style="background:${c.brand};padding:26px 28px">${brand}</td></tr>
<tr><td style="padding:4px 28px 30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows}
</table></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td align="center" style="padding:18px 20px 0;font-size:14px;color:${c.soft}">${esc([studio.name, studio.address, studio.city].filter(Boolean).join(', '))}<br>
<a href="${esc(`${look.baseUrl}/s/${studio.slug}/privacidad?lang=${look.lang}`)}" style="color:${c.soft}">${esc(dict(look.lang).legal.privacy)}</a><br><br>
<b style="color:${c.ink};letter-spacing:.04em">ANAX</b> Firma</td></tr></table>
</td></tr></table></body></html>`;
}

export const mailTitle = (text: string): string => `<tr><td style="padding:28px 0 6px;font-size:24px;font-weight:700;line-height:1.25">${esc(text)}</td></tr>`;
export const mailText = (html: string): string => `<tr><td style="padding:8px 0">${html}</td></tr>`;
export const mailSmall = (look: Brand, html: string): string => `<tr><td style="padding:18px 0 0;font-size:14px;color:${mailColors(look).soft}">${html}</td></tr>`;

export function mailButton(look: Brand, label: string, url: string): string {
  const color = mailColors(look).brand;
  return `<tr><td style="padding:14px 0 10px"><a href="${esc(url)}" style="display:inline-block;background:${color};color:${inkFor(color)};text-decoration:none;font-weight:700;padding:13px 24px;border-radius:99px">${esc(label)}</a></td></tr>`;
}

/** Lo que se guarda en la bandeja del panel en lugar del botón: el enlace es personal y no debe quedar ahí. */
export function mailButtonStored(look: Brand, label: string): string {
  const { soft } = mailColors(look);
  return `<tr><td style="padding:14px 0 10px"><span style="display:inline-block;border:1px dashed ${soft};color:${soft};padding:12px 22px;border-radius:99px">${esc(label)} (enlace personal, no se guarda aquí)</span></td></tr>`;
}
