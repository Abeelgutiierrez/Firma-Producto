// Almacenamiento de la app a partir de la configuración: Postgres y claves de cifrado.
import type { Config } from '../config.js';
import { loadKeyRing } from '../crypto/keys.js';
import type { KeyRing } from '../crypto/keys.js';
import type { Db } from '../db/db.js';
import { openDb } from '../db/open.js';
import { backupsFor, makeBackup } from '../ops/backup.js';
import { PgPdfStorage } from './pdf-storage.js';
import { PgStore } from './pg-store.js';
import { encryptPlainData } from './reencrypt.js';

export async function openStore(config: Config): Promise<{ db: Db; store: PgStore; pdfs: PgPdfStorage; keys: KeyRing }> {
  const keys = loadKeyRing(config);
  // Antes de cambiar la estructura de una base con datos, una copia: si la actualización sale mal, se puede volver atrás.
  const backups = backupsFor(config);
  const db = await openDb(config, backups ? async (d) => {
    const { name } = await makeBackup(d, backups);
    console.log(`  Copia de seguridad antes de actualizar la base: ${name}`);
  } : undefined);
  await encryptPlainData(db, keys);
  return { db, store: new PgStore(db, keys), pdfs: new PgPdfStorage(db, keys), keys };
}
