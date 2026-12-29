// CSV para Excel en castellano: separado por «;», con BOM para que lea bien los acentos.
const cell = (v: unknown): string => {
  let s = String(v ?? '');
  // Un valor que empieza por estos signos Excel lo ejecutaría como fórmula.
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d\s.,]*$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export const csv = (rows: unknown[][]): string => `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
