// Copias de seguridad (AF-30). Guía: docs/copias.md. El servidor hace una al día con BACKUP_KEYS.
//   npm run copia -- clave [id]            → clave nueva para BACKUP_KEYS (no la guarda en ningún sitio)
//   npm run copia -- crear                 → hace una copia ahora
//   npm run copia -- listar                → las que hay, en el servidor y fuera
//   npm run copia -- comprobar <fichero>   → la lee entera y dice qué lleva, sin tocar ninguna base
//   npm run copia -- traer <nombre>        → la baja del almacén externo a BACKUP_DIR
//   npm run copia -- restaurar <fichero>   → la carga en la base de DATABASE_URL (o DATA_DIR), que tiene que estar vacía
// En la imagen Docker: node dist/scripts/copia.js <orden> …
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvFile, readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { KeyRing } from '../src/crypto/keys.js';
import { connect } from '../src/db/open.js';
import { verifyConsent } from '../src/domain/verify.js';
import { backupsFor, inspectBackup, localBackups, makeBackup, restoreBackup, rowsOf } from '../src/ops/backup.js';
import type { BackupConfig, BackupSummary } from '../src/ops/backup.js';
import { openStore } from '../src/storage/open-store.js';

const size = (bytes: number): string => (bytes < 1e6 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
const seconds = (since: number): string => `${((Date.now() - since) / 1000).toFixed(1)} s`;
const describe = (s: BackupSummary): string => `${rowsOf(s)} filas del ${s.createdAt.slice(0, 16).replace('T', ' a las ')} (UTC), versión de la base ${s.migrations.at(-1)?.slice(0, 3) ?? '—'}
  ${Object.entries(s.tables).filter(([, n]) => n).map(([t, n]) => `${t} ${n}`).join(', ')}`;

/** Fichero que se pide: una ruta o el nombre de una de las copias de BACKUP_DIR. */
function find(config: BackupConfig, name: string | undefined): string {
  if (!name) throw new Error('Falta el nombre del fichero.');
  const file = [path.resolve(name), path.join(config.dir, name)].find((f) => fs.existsSync(f));
  if (!file) throw new Error(`No encuentro «${name}», ni como ruta ni en ${config.dir}.`);
  return file;
}

async function restore(config: Config, backups: BackupConfig, name: string | undefined): Promise<void> {
  const file = find(backups, name);
  const started = Date.now();
  const target = await connect(config);
  try {
    console.log(`Restaurando ${path.basename(file)}…`);
    console.log(`✔ ${describe(await restoreBackup(target, backups.keys, file))}`);
  } finally {
    await target.close();
  }
  // Como al arrancar la app: aplica las migraciones que falten. Después se comprueba lo firmado, con DATA_KEYS.
  const { db, store, pdfs } = await openStore({ ...config, backup: { ...config.backup, keys: '' } });
  try {
    let total = 0;
    const broken: string[] = [];
    for (const studio of await store.listStudios()) {
      for (const consent of await store.consentsOf(studio.id)) {
        total++;
        if (!(await verifyConsent({ store, pdfs }, consent)).ok) broken.push(consent.id);
      }
    }
    console.log(`${broken.length ? '✖' : '✔'} ${total} consentimientos comprobados${broken.length ? `; no cuadran: ${broken.join(', ')}` : ': todos cuadran'}. Tiempo total: ${seconds(started)}.`);
    if (broken.length) process.exitCode = 1;
  } finally {
    await db.close();
  }
}

async function main(): Promise<void> {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'clave') {
    console.log(KeyRing.generate(arg ?? `c${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`));
    return;
  }
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const backups = backupsFor(config);
  if (!['crear', 'listar', 'comprobar', 'traer', 'restaurar'].includes(cmd ?? '')) throw new Error('Uso: npm run copia -- clave | crear | listar | comprobar <fichero> | traer <nombre> | restaurar <fichero>');
  if (!backups) throw new Error('Falta BACKUP_KEYS. Crea una clave con: npm run copia -- clave');

  if (cmd === 'crear') {
    const started = Date.now();
    const db = await connect(config);
    try {
      const done = await makeBackup(db, backups);
      console.log(`✔ ${done.name} (${size(done.bytes)}, ${seconds(started)})${done.remote ? ', guardada también fuera del servidor' : ''}\n  ${describe(done.summary)}`);
    } finally {
      await db.close();
    }
  } else if (cmd === 'listar') {
    const here = localBackups(backups.dir);
    console.log(`En ${backups.dir}: ${here.length || 'ninguna'}`);
    for (const f of here) console.log(`  ${f}  ${size(fs.statSync(path.join(backups.dir, f)).size)}`);
    if (backups.remote) {
      const away = await backups.remote.list();
      console.log(`Fuera del servidor: ${away.length || 'ninguna'}`);
      for (const f of away) console.log(`  ${f}`);
    }
  } else if (cmd === 'comprobar') {
    console.log(`✔ La copia está entera: ${describe(await inspectBackup(find(backups, arg), backups.keys))}`);
  } else if (cmd === 'traer') {
    if (!backups.remote) throw new Error('No hay almacén externo configurado (BACKUP_S3_…).');
    if (!arg) throw new Error('Falta el nombre de la copia. Las que hay: npm run copia -- listar');
    fs.mkdirSync(backups.dir, { recursive: true });
    const file = path.join(backups.dir, path.basename(arg));
    await backups.remote.get(path.basename(arg), file);
    console.log(`✔ ${file}`);
  } else {
    await restore(config, backups, arg);
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
