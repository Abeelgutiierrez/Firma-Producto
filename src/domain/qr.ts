// Genera un código QR en SVG con la librería qrcode-generator de Kazuhiko Arase (MIT).
import qrcode from 'qrcode-generator';

export function qrSvg(text: string, { size = 320, color = '#111111', margin = 2 } = {}): string {
  // La librería codifica bytes: pasamos el texto en UTF-8 como cadena "binaria".
  const bytes = Buffer.from(text, 'utf8').toString('latin1');
  const qr = qrcode(0, 'M');
  qr.addData(bytes, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const total = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="${color}"/></svg>`;
}
