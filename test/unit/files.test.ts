// AF-36, AF-41 · Ficheros que salen de la aplicación: ZIP y CSV. Solo datos ficticios.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { bodyHtml, parseBody } from '../../src/domain/body.js';
import { csv } from '../../src/domain/csv.js';
import { zip } from '../../src/domain/zip.js';
import { unzip } from '../zip.js';

describe('ZIP', () => {
  it('se lee igual que se escribió, con acentos en los nombres y ficheros vacíos', () => {
    const random = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251));
    const files = unzip(zip([{ name: 'LÉEME ñ.txt', data: 'hola '.repeat(500) }, { name: 'carpeta/datos.bin', data: random }, { name: 'vacio.txt', data: '' }]));
    assert.deepEqual([...files.keys()], ['LÉEME ñ.txt', 'carpeta/datos.bin', 'vacio.txt']);
    assert.equal(files.get('LÉEME ñ.txt')?.toString(), 'hola '.repeat(500));
    assert.deepEqual(files.get('carpeta/datos.bin'), random);
    assert.equal(files.get('vacio.txt')?.length, 0);
  });

  it('un ZIP sin ficheros también es válido', () => {
    assert.equal(unzip(zip([])).size, 0);
    assert.ok(zlib.crc32('123456789') === 0xcbf43926);
  });
});

describe('CSV para Excel', () => {
  it('separa por punto y coma y protege comillas y saltos de línea', () => {
    assert.equal(csv([['a', 'b;c', 'di "hola"', 'x\ny'], [1, null, undefined, true]]), '\uFEFFa;"b;c";"di ""hola""";"x\ny"\r\n1;;;true\r\n');
  });

  it('nada de lo que escribe un cliente se ejecuta como fórmula', () => {
    const [line] = csv([['=HYPERLINK("http://x")', '+34600000000', '-5', '@SUM(A1)', '-1+cmd|x', '\t=1']]).slice(1).split('\r\n');
    assert.equal(line, `"'=HYPERLINK(""http://x"")";+34600000000;-5;'@SUM(A1);'-1+cmd|x;'\t=1`);
  });
});

describe('textos largos', () => {
  it('separa párrafos y listas y escapa el HTML', () => {
    assert.deepEqual(parseBody('Uno\n\n- a\n- b\nDos'), [{ type: 'p', text: 'Uno' }, { type: 'ul', items: ['a', 'b'] }, { type: 'p', text: 'Dos' }]);
    assert.equal(bodyHtml('<b>\n- <i>'), '<p>&lt;b&gt;</p><ul><li>&lt;i&gt;</li></ul>');
  });
});
