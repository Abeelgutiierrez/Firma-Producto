// Plantilla común de los correos al cliente: cabecera con el color y el logo del estudio.
import type { Studio } from './types.js';
import { esc } from './util.js';

export function brandColor(studio: Studio): string {
  return /^#[0-9a-f]{6}$/i.test(studio.color) ? studio.color : '#111111';
}

/** `rows` son filas <tr> de la tabla central (ya escapadas por quien las construye). */
export function brandedEmail(studio: Studio, subject: string, rows: string): string {
  const logo = studio.logo
    ? `<img src="${esc(studio.logo)}" alt="${esc(studio.name)}" style="max-height:56px;max-width:180px;margin-bottom:8px">`
    : `<div style="font-size:20px;font-weight:700;color:#fff">${esc(studio.name)}</div>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f2ef;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d1d24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f2ef;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:${brandColor(studio)};padding:26px 28px;text-align:center">${logo}</td></tr>
${rows}
</table></td></tr></table></body></html>`;
}
