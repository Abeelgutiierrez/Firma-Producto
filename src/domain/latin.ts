// Letras que se pueden imprimir en los PDF. Usan las fuentes estándar, que solo tienen los caracteres de WinAnsi:
// cubren el castellano, el catalán y casi toda Europa occidental. Al resto de letras latinas se les quita el
// signo (Ł → L, ș → s), como hacen los documentos de identidad en su zona de lectura mecánica. El texto exacto
// está siempre en la copia firmada.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Letras latinas que no se descomponen en letra + signo. */
const LETTERS: Record<string, string> = {
  ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ħ: 'h', Ħ: 'H', ı: 'i', ĸ: 'k', ŋ: 'n', Ŋ: 'N', ŧ: 't', Ŧ: 'T', ŀ: 'l·', Ŀ: 'L·', ẞ: 'SS', ə: 'e', Ə: 'E',
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2015': '—', '\u2212': '-', '\u02BC': '’', '\u2032': '’', '\u2033': '”',
};

function printable(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return ch.length === 1 && ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff && c !== 0xad) || WIN_ANSI_EXTRA.includes(ch));
}

/** Lo que se imprime para un carácter, o null si es una letra o un número de otro alfabeto. */
function convert(ch: string): string | null {
  if (ch === '\n' || printable(ch)) return ch;
  if (/\s/u.test(ch)) return ' ';
  const known = LETTERS[ch];
  if (known !== undefined) return known;
  const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
  if (base !== ch && base !== '' && [...base].every(printable)) return base;
  // Emoji, dibujos y signos sueltos: no se imprimen. Letras y números de otros alfabetos: no se pueden perder.
  return /[\p{L}\p{N}]/u.test(ch) ? null : '';
}

const chars = (text: string): string[] => [...text.normalize('NFC')];

/** Texto listo para el PDF. */
export function toPrintable(text: string): string {
  return chars(text).map((ch) => convert(ch) ?? '?').join('');
}

/** ¿Tiene letras o números de otro alfabeto, que en el PDF se perderían? */
export function hasForeignLetters(text: string): boolean {
  return chars(text).some((ch) => convert(ch) === null);
}
