// PDF de los consentimientos, cifrados (AF-10): AES-256-GCM con las claves de DATA_KEYS, en Postgres.
// Nada se escribe en el disco del contenedor y solo el servidor puede leerlos.
// Un documento se guarda una vez y no cambia (AF-35): por eso no hay forma de sobrescribirlo ni de borrarlo suelto.
// Se guardan dentro de la transacción de su consentimiento, con insertPdf.
import type { KeyRing } from '../crypto/keys.js';
import type { Db, Queryable } from '../db/db.js';
import type { DocumentInfo } from '../domain/types.js';
import { CONTEXT } from './codec.js';
import type { NewDocument, PdfOwner, PdfStorage } from './store.js';

type Row = Record<string, unknown>;

const COLUMNS = 'name, consent_id, kind, session, version, sha256, created_at';

function toDocument(r: Row): DocumentInfo {
  const num = (v: unknown): number | null => (v === null ? null : Number(v));
  return {
    name: String(r.name), consentId: String(r.consent_id), kind: r.kind as DocumentInfo['kind'], session: num(r.session), version: num(r.version),
    sha256: r.sha256 === null ? null : String(r.sha256), createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export class PgPdfStorage implements PdfStorage {
  constructor(private readonly db: Db, private readonly keys: KeyRing) {}

  async list(consentId: string): Promise<DocumentInfo[]> {
    return (await this.db.query<Row>(`SELECT ${COLUMNS} FROM consent_pdfs WHERE consent_id = $1 ORDER BY created_at, version, name`, [consentId])).map(toDocument);
  }

  async get(consentId: string, name: string): Promise<{ info: DocumentInfo; bytes: Buffer } | null> {
    const [r] = await this.db.query<Row>(`SELECT ${COLUMNS}, data FROM consent_pdfs WHERE consent_id = $1 AND name = $2`, [consentId, name]);
    return r ? { info: toDocument(r), bytes: this.keys.decrypt(String(r.data), CONTEXT.pdf(name)) } : null;
  }
}

/** Guarda un PDF nuevo dentro de una transacción. Si ya hay uno con ese nombre, falla. */
export async function insertPdf(q: Queryable, keys: KeyRing, owner: PdfOwner, d: NewDocument, at: string): Promise<void> {
  await q.query('INSERT INTO consent_pdfs (name, studio_id, consent_id, data, created_at, kind, session, version, sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [d.name, owner.studioId, owner.consentId, keys.encrypt(Buffer.from(d.bytes), CONTEXT.pdf(d.name)), at, d.kind, d.session, d.version, d.sha256]);
}
