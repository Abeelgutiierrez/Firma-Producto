// PDFs firmados cifrados (AF-10): AES-256-GCM con las claves de DATA_KEYS, guardados en Postgres.
// Nada se escribe en el disco del contenedor y solo el servidor puede leerlos.
import { KeyRing } from '../crypto/keys.js';
import type { Db } from '../db/db.js';
import type { PdfOwner, PdfStorage } from './store.js';

export class PgPdfStorage implements PdfStorage {
  constructor(private readonly db: Db, private readonly keys: KeyRing) {}

  async put(name: string, bytes: Uint8Array, owner: PdfOwner): Promise<void> {
    const data = this.keys.encrypt(Buffer.from(bytes), `pdf:${name}`);
    await this.db.query(
      `INSERT INTO consent_pdfs (name, studio_id, consent_id, data) VALUES ($1, $2, $3, $4)
       ON CONFLICT (name) DO UPDATE SET data = $4 WHERE consent_pdfs.studio_id = $2`,
      [name, owner.studioId, owner.consentId, data],
    );
  }

  async get(name: string): Promise<Buffer | null> {
    if (!name) return null;
    const [row] = await this.db.query<{ data: string }>('SELECT data FROM consent_pdfs WHERE name = $1', [name]);
    return row ? this.keys.decrypt(row.data, `pdf:${name}`) : null;
  }

  async clear(): Promise<void> {
    await this.db.exec('TRUNCATE consent_pdfs');
  }
}

/** Vuelve a cifrar con la clave vigente los PDFs cifrados con otra (rotación, docs/claves.md). */
export async function reencryptPdfs(db: Db, keys: KeyRing): Promise<number> {
  const rows = await db.query<{ name: string; data: string }>('SELECT name, data FROM consent_pdfs');
  let changed = 0;
  for (const r of rows) {
    if (KeyRing.keyIdOf(r.data) === keys.current.id) continue;
    const plain = keys.decrypt(r.data, `pdf:${r.name}`);
    await db.query('UPDATE consent_pdfs SET data = $2 WHERE name = $1', [r.name, keys.encrypt(plain, `pdf:${r.name}`)]);
    changed++;
  }
  return changed;
}
