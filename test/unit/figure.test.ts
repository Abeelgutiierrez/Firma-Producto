// La figura en la que se toca la zona: las partes en los dos idiomas y cómo la reconoce el panel.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { figureOf, figurePicker } from '../../src/views/figure.js';
import type { FigureKey } from '../../src/profile/types.js';

const names = (key: FigureKey, lang: 'es' | 'ca'): string[] => [...figurePicker(key, lang).matchAll(/data-part="([^"]+)"/g)].map((m) => m[1] ?? '');

describe('figura de la zona', () => {
  it('lo que se toca en el formulario se marca después en el panel, en castellano y en catalán', () => {
    for (const key of ['cuerpo', 'cara', 'joyas'] as const) for (const lang of ['es', 'ca'] as const) {
      const parts = names(key, lang);
      assert.ok(parts.length > 2, `${key}: hay partes que tocar`);
      for (const part of parts) assert.match(figureOf(key, part), /class="on"/, `${key}, ${lang}: ${part}`);
    }
  });

  it('entiende lo que se escribe a mano y no inventa si no lo reconoce', () => {
    assert.match(figureOf('cuerpo', 'antebrazo izquierdo, por dentro'), /class="on"/);
    assert.match(figureOf('joyas', 'Hélix de la oreja izquierda'), /class="on"/);
    const marked = (key: FigureKey, zone: string): number => figureOf(key, zone).split('class="on"').length - 1;
    assert.equal(marked('joyas', 'Lòbul dret (segon forat)'), 1);
    assert.equal(marked('cuerpo', 'Espalda (omóplato)'), 1);
    assert.equal(marked('cuerpo', 'Costillas'), 2, 'sin decir el lado, los dos');
    assert.equal(figureOf('cuerpo', 'donde quedamos'), '');
    assert.equal(figureOf(undefined, 'Antebrazo izquierdo'), '');
  });

  it('la figura es una ayuda: quien usa lector de pantalla escribe la zona', () => {
    assert.match(figurePicker('cuerpo', 'es'), /aria-hidden="true"/);
  });
});
