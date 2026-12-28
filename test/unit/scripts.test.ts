// Los comandos de operación, ejecutados como los usaría una persona: que arrancan, dicen qué falta y no dejan nada a medias.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { perfil } from '../../negocio/perfil.js';
import { KeyRing } from '../../src/crypto/keys.js';
import { pdfText } from '../pdf.js';

let dir = '';
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comandos-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

/** Sin las variables del equipo que ejecuta las pruebas, y sin su .env. */
function run(script: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  const { PATH = '', SystemRoot = '', TEMP = '' } = process.env;
  const tsx = path.resolve('node_modules/tsx/dist/cli.mjs');
  return new Promise((resolve) => {
    execFile(process.execPath, [tsx, path.resolve(`scripts/${script}.ts`), ...args], {
      cwd: dir, env: { PATH, SystemRoot, TEMP, BRAND_DIR: path.resolve('negocio/marca'), DATA_DIR: path.join(dir, 'datos'), ...env },
    }, (err, stdout, stderr) => resolve({ code: err ? Number(err.code ?? 1) : 0, out: stdout + stderr }));
  });
}

describe('npm run negocio', () => {
  it('comprueba el perfil y dice qué ofrece', async () => {
    const { code, out } = await run('negocio', []);
    assert.equal(code, 0, out);
    assert.ok(out.includes(`perfil «${perfil.id}»`) && out.includes('Todo en orden'));
    for (const s of perfil.services) assert.ok(out.includes(s.label.es));
  });

  it('saca los textos para el asesor y un ejemplo de cada documento', async () => {
    const [texts, samples] = await Promise.all([run('negocio', ['textos', path.join(dir, 't')]), run('negocio', ['muestras', path.join(dir, 'm')])]);
    assert.equal(texts.code + samples.code, 0, texts.out + samples.out);
    for (const lang of perfil.languages) {
      const doc = fs.readFileSync(path.join(dir, 't', `textos-${perfil.id}-${lang}.md`), 'utf8');
      assert.doesNotMatch(doc, /undefined|\{\w+\}|\[object/);
      for (const s of perfil.services) assert.ok(doc.includes(`## ${s.label[lang]}`));
      assert.ok(doc.includes('[titular]'));
    }
    const files = fs.readdirSync(path.join(dir, 'm'));
    assert.equal(files.length, perfil.services.length * perfil.languages.length * 3);
    for (const f of files.filter((x) => x.endsWith('justificante.pdf'))) assert.doesNotMatch(await pdfText(fs.readFileSync(path.join(dir, 'm', f))), /undefined|\{\w+\}/, f);
  });
});

describe('npm run copia y npm run sello', () => {
  it('dan una clave válida y explican qué falta', async () => {
    const [key, noKey, usage, noTsa, badTsa] = await Promise.all([
      run('copia', ['clave', 'c1']), run('copia', ['crear']), run('copia', []), run('sello', ['probar']), run('sello', ['otra']),
    ]);
    assert.equal(KeyRing.parse(key.out.trim()).current.id, 'c1');
    assert.ok(noKey.code === 1 && noKey.out.includes('Falta BACKUP_KEYS'));
    assert.ok(usage.code === 1 && usage.out.includes('Uso: npm run copia'));
    assert.ok(noTsa.code === 1 && noTsa.out.includes('Falta TSA_URL'));
    assert.ok(badTsa.code === 1 && badTsa.out.includes('Uso: npm run sello'));
  });

  it('una copia hecha y restaurada con el comando', async () => {
    const env = { BACKUP_KEYS: KeyRing.generate('c1'), BACKUP_DIR: path.join(dir, 'copias'), DATA_KEYS: KeyRing.generate('k1') };
    // `estado` crea la base con todas sus tablas.
    assert.match((await run('sello', ['estado'], env)).out, /Sellados: 0/);
    const made = await run('copia', ['crear'], env);
    assert.equal(made.code, 0, made.out);
    const [name] = fs.readdirSync(env.BACKUP_DIR);
    assert.ok(name);
    const restored = await run('copia', ['restaurar', name], { ...env, DATA_DIR: path.join(dir, 'otra') });
    assert.match(restored.out, /0 consentimientos comprobados: todos cuadran/);
  });
});
