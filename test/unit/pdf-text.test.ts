// AF-27 · El PDF escribe bien el catalán con las fuentes estándar (WinAnsi). Solo datos ficticios.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { clean } from '../../src/pdf/pdf.js';

const CATALAN = 'Autoritzo el tractament de les meves dades: àèéíïòóúüç ÀÈÉÍÏÒÓÚÜÇ, col·legi, il·lusió, Lleida';

describe('texto del PDF en catalán (AF-27)', () => {
  it('conserva todas las letras catalanas', () => {
    assert.equal(clean(CATALAN), CATALAN);
  });

  it('la ŀ precompuesta y las letras descompuestas se escriben bien', () => {
    assert.equal(clean('coŀlegi Ŀ'), 'col·legi L·');
    assert.equal(clean('a\u0300 c\u0327'), 'à ç', 'acentos combinados (NFD) → NFC');
  });

  it('Helvetica estándar dibuja el texto sin errores', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    assert.doesNotThrow(() => doc.addPage().drawText(clean(CATALAN), { font, size: 10 }));
    assert.ok(font.widthOfTextAtSize(clean('l·l'), 10) > font.widthOfTextAtSize('ll', 10));
  });

  it('lo que no cabe en WinAnsi se sustituye en vez de romper el PDF', () => {
    assert.equal(clean('Ωmega ✓'), '?mega ?');
  });
});
