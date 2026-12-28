// AF-27, AF-38 · Castellano y catalán dicen lo mismo: las mismas claves, los mismos huecos y nada a medias.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONSENT, laser, micropigmentation, piercing, tattoo } from '../../src/catalogue/index.js';
import { studioNotice, studioPrivacy, platformNotice, platformPrivacy } from '../../src/catalogue/legal.js';
import { hasForeignLetters } from '../../src/domain/latin.js';
import { ca } from '../../src/i18n/ca.js';
import { es } from '../../src/i18n/es.js';
import { pickLang } from '../../src/i18n/index.js';
import type { Text } from '../../src/profile/types.js';
import { TEST_PROFILE, testStudio } from '../helpers.js';

type Leaf = [string, unknown];
const leaves = (v: unknown, at = ''): Leaf[] =>
  v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => leaves(x, at ? `${at}.${k}` : k)) : [[at, v]];

/** Todos los textos del catálogo, con su sitio. */
function texts(v: unknown, at = ''): Array<[string, Text]> {
  if (!v || typeof v !== 'object') return [];
  if ('es' in v && typeof v.es === 'string') return [[at, v as Text]];
  return Object.entries(v).flatMap(([k, x]) => texts(x, `${at}.${k}`));
}

describe('los textos de la interfaz', () => {
  it('tienen las mismas claves en los dos idiomas, y ninguna vacía', () => {
    const [a, b] = [leaves(es), leaves(ca)];
    assert.deepEqual(b.map(([k]) => k), a.map(([k]) => k));
    for (const [k, v] of [...a, ...b]) assert.ok(typeof v === 'function' || typeof v === 'boolean' || String(v).trim(), k);
  });

  it('las frases con datos reciben los mismos y los usan', () => {
    const catalan = new Map(leaves(ca));
    for (const [k, v] of leaves(es)) {
      const other = catalan.get(k);
      if (typeof v !== 'function') { assert.equal(typeof other, typeof v, k); continue; }
      assert.ok(typeof other === 'function' && other.length === v.length, `${k}: distinto número de datos`);
    }
  });

  it('se elige el que pide la persona, luego el de la visita anterior y luego el del navegador', () => {
    const both = ['es', 'ca'] as const;
    assert.equal(pickLang(both, ['ca', 'es'], 'es'), 'ca');
    assert.equal(pickLang(both, [null, undefined], 'ca-ES,ca;q=0.9,es;q=0.8'), 'ca');
    assert.equal(pickLang(both, ['fr'], 'fr-FR,en;q=0.5'), 'es', 'si no hay ninguno, el primero del negocio');
    assert.equal(pickLang(['ca'], ['es'], 'es'), 'ca');
  });
});

describe('el catálogo de la plantilla', () => {
  const all = [...texts({ tattoo, piercing, micropigmentation, laser }), ...texts(CONSENT, 'consent')];

  it('está entero en castellano y en catalán, con los mismos huecos', () => {
    const holes = (t = ''): string => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.ok(all.length > 200);
    for (const [k, t] of all) {
      assert.ok(t.es.trim() && t.ca?.trim(), k);
      assert.equal(holes(t.ca), holes(t.es), `${k}: huecos distintos`);
    }
  });

  it('se puede imprimir entero y no arrastra marcas ni comillas a medias', () => {
    for (const [k, t] of all) {
      for (const text of [t.es, t.ca ?? '']) {
        assert.ok(!hasForeignLetters(text), `${k}: letra que el PDF no sabe escribir`);
        assert.ok(!/undefined|TODO|\s{2,}(?!\n)[^\s]| ,|\.\.(?!\.)/.test(text.replace(/\n/g, '')), `${k}: «${text.slice(0, 60)}»`);
        assert.equal((text.match(/«/g) ?? []).length, (text.match(/»/g) ?? []).length, `${k}: comillas`);
      }
    }
  });

  it('cada servicio lleva las preguntas de salud con claves únicas y sus apartados en el mismo orden', () => {
    for (const s of [tattoo, piercing, micropigmentation, laser]) {
      assert.equal(new Set(s.health.map((h) => h.key)).size, s.health.length, s.key);
      assert.equal(s.information.at(-1)?.key, 'medico', s.key);
    }
    assert.equal(laser.minAge, 18);
  });
});

describe('privacidad y aviso legal (AF-26)', () => {
  const operator = { name: 'Empresa Ficticia, S.L.', nif: 'B00000000', address: 'Calle Falsa, 9', email: 'legal@anax.example' };

  it('llevan los datos del responsable en los dos idiomas y no dejan huecos', () => {
    const studio = testStudio();
    for (const lang of ['es', 'ca'] as const) {
      const pages = [studioPrivacy(TEST_PROFILE, studio, operator, lang), studioNotice(studio, operator, lang)].map((p) => JSON.stringify(p));
      for (const p of pages) assert.ok(!/undefined|\{\w+\}|\[object/.test(p), p.slice(0, 200));
      assert.ok(pages[0]?.includes('Titular Ficticia, S.L.') && pages[0].includes('hola@estudio.example'));
      assert.ok(pages[1]?.includes('B99999999'));
    }
    assert.ok(JSON.stringify(platformPrivacy(operator)).includes('legal@anax.example') && JSON.stringify(platformNotice(operator)).includes('Empresa Ficticia, S.L.'));
  });
});
