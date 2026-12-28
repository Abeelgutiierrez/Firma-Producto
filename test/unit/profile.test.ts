// AF-37 · El perfil de negocio: qué se comprueba antes de arrancar, qué se puede cambiar y cómo sale su marca.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { customize, laser, tattoo } from '../../src/catalogue/index.js';
import { draftReason, LEGAL_UPDATED } from '../../src/catalogue/legal.js';
import { textsVersion } from '../../src/domain/texts.js';
import { assertProfile, checkProfile } from '../../src/profile/check.js';
import { contrast, inkFor, readable } from '../../src/profile/color.js';
import { themeCss } from '../../src/profile/theme.js';
import { deCa, fill, tr } from '../../src/profile/types.js';
import type { BusinessProfile, ServiceDefinition, Theme } from '../../src/profile/types.js';
import { TEST_PROFILE, testService } from '../helpers.js';

let brandDir = '';
before(() => {
  brandDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marca-'));
  fs.writeFileSync(path.join(brandDir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(brandDir, 'logo.png'), 'png');
  fs.writeFileSync(path.join(brandDir, 'letra.woff2'), 'woff2');
  fs.writeFileSync(path.join(brandDir, 'enorme.png'), Buffer.alloc(300 * 1024));
});
after(() => { fs.rmSync(brandDir, { recursive: true, force: true }); });

type Change = Partial<Omit<BusinessProfile, 'brand'>> & { brand?: Partial<BusinessProfile['brand']> };
const withChange = (c: Change): BusinessProfile => ({ ...TEST_PROFILE, ...c, brand: { ...TEST_PROFILE.brand, ...c.brand } });
const errors = (c: Change): string[] => checkProfile(withChange(c), brandDir).errors;
const warnings = (c: Change): string[] => checkProfile(withChange(c), brandDir).warnings;
const withService = (over: Partial<ServiceDefinition>): Change => ({ services: [{ ...testService(), ...over }] });
const theme = (over: Partial<Theme['colors']>): Change => ({ brand: { theme: { ...TEST_PROFILE.brand.theme, colors: { ...TEST_PROFILE.brand.theme.colors, ...over } } } });

describe('la revisión del perfil', () => {
  it('uno completo no tiene errores', () => {
    assert.deepEqual(checkProfile(TEST_PROFILE, brandDir), { errors: [], warnings: [] });
    assert.equal(assertProfile(TEST_PROFILE, brandDir), TEST_PROFILE);
  });

  it('no deja arrancar con un texto sin traducir o con un hueco que no se puede rellenar', () => {
    assert.deepEqual(errors(withService({ label: { es: 'Tatuaje' } })), ['servicio tatuaje › nombre: falta el texto en «ca».']);
    assert.deepEqual(checkProfile({ ...withChange(withService({ label: { es: 'Tatuaje' } })), languages: ['es'] }, brandDir).errors, [], 'si solo hay castellano, basta');
    assert.match(errors(withService({ summary: { es: 'Precio {precio}', ca: 'Preu {precio}' } })).join(), /«\{precio\}» no se puede rellenar/);
    assert.throws(() => assertProfile(withChange(withService({ label: { es: '', ca: '' } })), brandDir), /tiene 2 error\(es\)/);
  });

  it('los textos son un borrador hasta que el asesor da por buenos justo esos (AF-23)', () => {
    const version = textsVersion(TEST_PROFILE);
    const reviewed = (c: Change): string | null => draftReason(withChange({ textsReview: { version, date: LEGAL_UPDATED }, ...c }));
    assert.match(draftReason(TEST_PROFILE) ?? '', /son un borrador/);
    assert.equal(reviewed({}), null);
    assert.equal(reviewed({ brand: { name: 'Otro nombre' }, textsReview: { version, date: '2099-01-01' } }), null, 'la marca no cambia lo que se firma');
    assert.match(reviewed(withService({ minAge: 17 })) ?? '', /han cambiado desde que los revisó/);
    assert.match(reviewed({ textsReview: { version, date: '2020-01-31' } }) ?? '', /avisos legales han cambiado.*31\/01\/2020/);
    assert.match(errors({ textsReview: { version, date: 'ayer' } }).join(), /textsReview/);
  });

  it('exige lo que obliga a informar el Decret 90/2008', () => {
    const list = errors(withService({ information: testService().information.filter((s) => s.key !== 'riesgos') }));
    assert.deepEqual(list, ['servicio tatuaje › información: falta el apartado «riesgos», los riesgos (art. 5.2.c) del Decret 90/2008.']);
    assert.match(errors(withService({ health: [] })).join(), /al menos una pregunta de salud/);
  });

  it('no deja ofrecer láser a menores', () => {
    assert.match(errors({ services: [{ ...testService('laser'), minAge: 16 }] }).join(), /láser no se puede ofrecer a menores de 18/);
  });

  it('avisa de claves repetidas, opciones mal puestas y límites', () => {
    assert.match(errors({ services: [testService(), testService()] }).join(), /clave repetida \(tatuaje\)/);
    assert.match(errors(withService({ key: 'Con Espacios' })).join(), /solo admite minúsculas/);
    assert.match(errors(withService({ fields: [{ key: 'uno', type: 'opciones', label: { es: 'Uno', ca: 'Un' }, options: [] }] })).join(), /necesita al menos dos/);
    assert.match(errors({ options: { ...TEST_PROFILE.options, copyLinkDays: 0, kioskIdleSeconds: 5 } }).join(), /copyLinkDays.*kioskIdleSeconds/);
    assert.match(errors({ singleStudio: 'Mal Escrito' }).join(), /singleStudio/);
    assert.match(errors({ languages: [] }).join(), /al menos un idioma/);
    const same = testService().information[0]!.key;
    assert.match(errors({ consent: { ...TEST_PROFILE.consent, sections: [{ ...TEST_PROFILE.consent.sections[0]!, key: same }] } }).join(), /ya es común a todos/);
    assert.match(warnings(withService({ work: { products: null, fields: [] } })).join(), /no se anota ningún producto/);
  });

  it('no deja un texto ilegible', () => {
    assert.match(errors(theme({ ink: '#999999' })).join(), /texto sobre el fondo tiene contraste/);
    assert.match(errors(theme({ soft: '#cccccc' })).join(), /texto secundario/);
    assert.match(errors(theme({ accent: 'violeta' })).join(), /tiene que ser un color como/);
    assert.match(warnings(theme({ accent: '#fff6cc' })).join(), /apenas se distingue/);
  });

  it('comprueba los ficheros de la marca y no deja salir de su carpeta', () => {
    assert.deepEqual(errors({ brand: { logo: 'logo.svg', logoImage: 'logo.png' } }), []);
    assert.match(errors({ brand: { logo: 'no-esta.svg' } }).join(), /no existe negocio\/marca\/no-esta\.svg/);
    assert.match(errors({ brand: { logo: '../../package.json' } }).join(), /tiene que ser \.svg o \.png/);
    assert.match(errors({ brand: { logoImage: '../logo.png' } }).join(), /no existe/);
    assert.match(warnings({ brand: { logo: 'logo.svg' } }).join(), /llevarán el nombre escrito/);
    assert.match(warnings({ brand: { logoImage: 'enorme.png' } }).join(), /pesa 300 KB/);
  });
});

describe('cambiar un servicio del catálogo', () => {
  it('cambia lo que se dice y deja lo demás', () => {
    const s = customize(tattoo, {
      minAge: 18, information: { riesgos: { body: { es: 'Riesgos propios', ca: 'Riscos propis' } } }, removeHealth: [tattoo.health[0]!.key],
      addHealth: [{ key: 'propia', level: 'revisar', label: { es: '¿Propia?', ca: 'Pròpia?' } }],
      addInformation: [{ key: 'extra', title: { es: 'Extra', ca: 'Extra' }, body: { es: 'Más', ca: 'Més' } }],
    });
    assert.equal(s.minAge, 18);
    assert.equal(s.key, tattoo.key);
    assert.equal(s.information.find((x) => x.key === 'riesgos')?.body.es, 'Riesgos propios');
    assert.equal(s.information.find((x) => x.key === 'riesgos')?.title, tattoo.information.find((x) => x.key === 'riesgos')?.title);
    assert.equal(s.information.at(-2)?.key, 'extra', 'antes de «cuándo ir al médico»');
    assert.equal(s.health.length, tattoo.health.length);
    assert.equal(s.health.at(-1)?.key, 'propia');
    assert.equal(tattoo.minAge === 18, false, 'el catálogo no cambia');
  });

  it('una clave mal escrita falla en vez de no hacer nada', () => {
    assert.throws(() => customize(laser, { information: { riezgos: null } }), /no hay ningún apartado «riezgos»/);
    assert.throws(() => customize(laser, { removeHealth: ['nada'] }), /no hay ninguna pregunta/);
  });
});

describe('textos y colores', () => {
  it('en catalán apostrofa «de» ante vocal', () => {
    assert.equal(deCa('Anna'), 'd’Anna');
    assert.equal(deCa('Hèctor'), 'd’Hèctor');
    assert.equal(deCa('Rossé'), 'de Rossé');
    assert.equal(fill('Fotos de {estudio}', { estudio: 'Agulla' }, 'ca'), 'Fotos d’Agulla');
    assert.equal(fill('Fotos de {estudio}', { estudio: 'Aguja' }), 'Fotos de Aguja');
    assert.equal(fill('Hola {nadie}', {}), 'Hola {nadie}');
    assert.equal(tr({ es: 'Uno' }, 'ca'), 'Uno', 'sin traducir, en castellano');
  });

  it('cualquier color de marca da textos que se leen', () => {
    for (const color of ['#ffee00', '#000000', '#ffffff', '#c9a96e', '#4a3aa7', '#ff0055']) {
      assert.ok(contrast(inkFor(color), color) >= 4.5, `${color} con su tinta`);
      assert.ok(contrast(readable(color, '#ffffff'), '#ffffff') >= 4.5, `${color} como texto`);
      assert.ok(contrast(readable(color, '#ede7e3'), '#ede7e3') >= 4.5, `${color} sobre crema`);
    }
  });

  it('la hoja de estilos sale del perfil, con sus letras y colores', () => {
    const css = themeCss(withChange({ brand: { theme: { ...TEST_PROFILE.brand.theme, fonts: {
      text: TEST_PROFILE.brand.theme.fonts.text, display: { name: 'Serif "Propia"', fallback: 'serif', files: [{ src: 'letra.woff2', weight: '400' }, { src: '/static/fuentes/x.woff2', weight: '700' }] },
    } } } }));
    assert.match(css, /--paper: #ffffff;/);
    assert.match(css, /--accent: #334499;/);
    assert.match(css, /--display-font: "Serif Propia", serif;/);
    assert.match(css, /url\("\/marca\/letra\.woff2"\)/);
    assert.match(css, /url\("\/static\/fuentes\/x\.woff2"\)/);
  });
});
