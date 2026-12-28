// Cambio de clave (docs/claves.md): vuelve a cifrar con la vigente lo cifrado con otra, o lo que se guardó en claro
// antes de que se cifrara. También rehace los códigos de las cadenas de hechos, que dependen de la clave.
// Se puede interrumpir y repetir: va por lotes y lo que ya está al día se salta.
import type { KeyRing } from '../crypto/keys.js';
import type { Db, Queryable } from '../db/db.js';
import { CONTEXT, eventMac, sameMac } from './codec.js';

export interface ReencryptResult {
  /** Filas cambiadas por tipo de dato. */
  changed: Record<string, number>;
  /** Consentimientos cuya cadena de hechos ya no cuadraba: no se tocan, para no tapar una manipulación. */
  broken: string[];
}

interface Table {
  label: string;
  table: string;
  column: string;
  keys: string[];
  context: (r: Record<string, unknown>) => string;
  /** Protegida por un disparador: hay que pedir permiso en la transacción. */
  guarded: boolean;
  /** Pudo guardarse en claro (empieza por «{»). */
  mayBePlain: boolean;
}

const TABLES: Table[] = [
  { label: 'cuestionarios de salud', table: 'consent_health', column: 'payload', keys: ['consent_id'], context: (r) => CONTEXT.health(String(r.consent_id)), guarded: false, mayBePlain: true },
  { label: 'copias firmadas', table: 'consent_records', column: 'data', keys: ['consent_id'], context: (r) => CONTEXT.record(String(r.consent_id)), guarded: true, mayBePlain: false },
  { label: 'documentos PDF', table: 'consent_pdfs', column: 'data', keys: ['name'], context: (r) => CONTEXT.pdf(String(r.name)), guarded: true, mayBePlain: false },
  {
    label: 'sesiones', table: 'work_sessions', column: 'data', keys: ['consent_id', 'session', 'version'], guarded: true, mayBePlain: true,
    context: (r) => CONTEXT.session(String(r.consent_id), Number(r.session), Number(r.version)),
  },
];

const BATCH = 50;

async function allowRekey(q: Queryable): Promise<void> {
  await q.query("SELECT set_config('firma.cambio_clave', 'on', true)");
}

/** Principio de todo lo cifrado con la clave vigente, para LIKE. */
const currentPrefix = (keys: KeyRing): string => `v1.${keys.current.id.replace(/_/g, '\\_')}.%`;

/** Por lotes, para no tener todos los PDF en memoria a la vez. */
async function reencryptTable(db: Db, keys: KeyRing, t: Table, onlyPlain: boolean): Promise<number> {
  const cols = t.keys.join(', ');
  const pending = onlyPlain ? `${t.column} LIKE '{%'` : `${t.column} NOT LIKE $1`;
  const params = onlyPlain ? [] : [currentPrefix(keys)];
  let changed = 0;
  for (;;) {
    const n = await db.tx(async (q) => {
      if (t.guarded) await allowRekey(q);
      const rows = await q.query<Record<string, unknown>>(`SELECT ${cols}, ${t.column} AS stored FROM ${t.table} WHERE ${pending} ORDER BY ${cols} LIMIT ${BATCH} FOR UPDATE`, params);
      for (const r of rows) {
        const stored = String(r.stored);
        const plain = t.mayBePlain && stored.startsWith('{') ? Buffer.from(stored) : keys.decrypt(stored, t.context(r));
        await q.query(`UPDATE ${t.table} SET ${t.column} = $1 WHERE ${t.keys.map((k, i) => `${k} = $${i + 2}`).join(' AND ')}`,
          [keys.encrypt(plain, t.context(r)), ...t.keys.map((k) => r[k])]);
      }
      return rows.length;
    });
    changed += n;
    if (n < BATCH) return changed;
  }
}

/** Cada cadena, entera y en su transacción: se comprueba con las claves antiguas y se rehace con la vigente. */
async function reencryptEvents(db: Db, keys: KeyRing): Promise<{ changed: number; broken: string[] }> {
  const ids = await db.query<{ consent_id: string }>('SELECT DISTINCT consent_id FROM consent_events WHERE mac_key <> $1 OR data NOT LIKE $2 ORDER BY consent_id',
    [keys.current.id, currentPrefix(keys)]);
  let changed = 0;
  const broken: string[] = [];
  for (const { consent_id: consentId } of ids) {
    await db.tx(async (q) => {
      await allowRekey(q);
      await q.query('SELECT 1 FROM consents WHERE id = $1 FOR UPDATE', [consentId]);
      const rows = await q.query<Record<string, unknown>>('SELECT * FROM consent_events WHERE consent_id = $1 ORDER BY seq', [consentId]);
      let before = '';
      let after = '';
      const updates: unknown[][] = [];
      for (const [i, r] of rows.entries()) {
        const seq = Number(r.seq);
        const context = CONTEXT.event(consentId, seq);
        const plain = keys.decrypt(String(r.data), context).toString('utf8');
        const event = {
          consentId, seq, kind: String(r.kind), at: new Date(r.at as string | Date).toISOString(), userId: r.user_id === null ? null : String(r.user_id),
          userName: String(r.user_name), data: JSON.parse(plain) as Record<string, unknown>,
        };
        if (seq !== i + 1 || String(r.prev_mac) !== before || !sameMac(String(r.mac), eventMac(keys, { ...event, prevMac: before }, String(r.mac_key)))) {
          broken.push(consentId);
          return;
        }
        before = String(r.mac);
        const mac = String(eventMac(keys, { ...event, prevMac: after }));
        updates.push([consentId, seq, keys.encrypt(plain, context), after, mac, keys.current.id]);
        after = mac;
      }
      for (const u of updates) await q.query('UPDATE consent_events SET data = $3, prev_mac = $4, mac = $5, mac_key = $6 WHERE consent_id = $1 AND seq = $2', u);
      changed += updates.length;
    });
  }
  return { changed, broken };
}

export async function reencryptAll(db: Db, keys: KeyRing): Promise<ReencryptResult> {
  const changed: Record<string, number> = {};
  for (const t of TABLES) changed[t.label] = await reencryptTable(db, keys, t, false);
  const events = await reencryptEvents(db, keys);
  changed['hechos'] = events.changed;
  return { changed, broken: events.broken };
}

/** Cifra lo que una migración haya dejado en claro. Se llama al arrancar: casi siempre no hay nada que hacer. */
export async function encryptPlainData(db: Db, keys: KeyRing): Promise<number> {
  let n = 0;
  for (const t of TABLES) if (t.mayBePlain) n += await reencryptTable(db, keys, t, true);
  return n;
}
