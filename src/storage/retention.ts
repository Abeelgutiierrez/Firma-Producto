// AF-25 · Borrado automático de lo que ha superado su plazo de conservación.
// Los plazos los fija el asesor (AF-23) y se configuran con RETENTION (docs/conservacion.md). Sin RETENTION,
// solo se limpia lo técnico caducado (sesiones, enlaces de recuperación y de copia, PDFs huérfanos).
// Todo ocurre en una transacción y deja constancia en purge_log (sin datos personales).
import type { Db, Queryable } from '../db/db.js';
import { LEGAL_MONTHS } from '../domain/clients.js';
import { allowPurge } from './pg-store.js';

/** Meses que se conserva cada tipo de dato. null = no se borra por plazo. */
export interface RetentionPolicy {
  /**
   * Consentimiento firmado con sus documentos, sesiones y hechos (van juntos). Cuenta desde la firma o, si es
   * posterior, desde la última sesión o la última reacción adversa anotada.
   */
  consentimientos: number | null;
  /** Clientes sin ningún consentimiento conservado, desde su última actualización. Se borran con sus correos. */
  clientes: number | null;
  /** Correos enviados o simulados, desde su envío. */
  correos: number | null;
  /** Registro de accesos, desde cada entrada. */
  accesos: number | null;
}

export const NO_RETENTION: RetentionPolicy = { consentimientos: null, clientes: null, correos: null, accesos: null };

export type PurgeKind = 'consentimientos' | 'pdfs' | 'clientes' | 'correos' | 'accesos' | 'caducados';

export interface PurgeCount { studioId: string | null; kind: PurgeKind; deleted: number }

/**
 * Lee RETENTION, p. ej. «consentimientos=60,clientes=36,correos=24,accesos=24» (meses).
 * Un tipo que no aparece no se borra. Lanza un error si el texto no es válido, para no arrancar con una política equivocada.
 */
export function parseRetention(text: string | undefined): RetentionPolicy {
  const policy: RetentionPolicy = { ...NO_RETENTION };
  if (!text?.trim()) return policy;
  for (const part of text.split(',')) {
    const [rawKey, rawValue] = part.split('=').map((x) => x.trim());
    if (!rawKey || !(rawKey in policy)) throw new Error(`RETENTION: tipo desconocido «${rawKey ?? ''}». Válidos: ${Object.keys(NO_RETENTION).join(', ')}.`);
    const months = Number(rawValue);
    if (!Number.isInteger(months) || months < 1 || months > 600) throw new Error(`RETENTION: «${rawKey}» necesita un número entero de meses (1–600).`);
    if (rawKey === 'consentimientos' && months < LEGAL_MONTHS) throw new Error(`RETENTION: los consentimientos se guardan al menos ${LEGAL_MONTHS} meses (Decret 90/2008, arts. 7 y 10.3).`);
    policy[rawKey as keyof RetentionPolicy] = months;
  }
  return policy;
}

export function describePolicy(p: RetentionPolicy): string {
  const parts = (Object.keys(p) as Array<keyof RetentionPolicy>).map((k) => `${k}=${p[k] ?? 'sin plazo'}`);
  return parts.join(', ');
}

export function hasRetention(p: RetentionPolicy): boolean {
  return Object.values(p).some((v) => v !== null);
}

/** Fecha límite: lo anterior a now − meses ha vencido. */
export function cutoff(now: Date, months: number): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

class DryRun extends Error {
  constructor(readonly counts: PurgeCount[]) { super('simulación'); }
}

/**
 * Borra lo vencido y devuelve cuánto por estudio y tipo. Con dryRun hace lo mismo dentro de la transacción
 * y la deshace: sirve para ver qué se borraría antes de activar un plazo.
 */
export async function purgeExpired(db: Db, policy: RetentionPolicy, now: Date, opts: { dryRun?: boolean } = {}): Promise<PurgeCount[]> {
  try {
    return await db.tx(async (q) => {
      const counts: PurgeCount[] = [];
      const add = (kind: PurgeKind, rows: Array<{ studio_id: string | null }>): void => {
        const by = new Map<string | null, number>();
        for (const r of rows) by.set(r.studio_id, (by.get(r.studio_id) ?? 0) + 1);
        for (const [studioId, deleted] of by) counts.push({ studioId, kind, deleted });
      };
      const at = now.toISOString();

      await allowPurge(q);
      // La copia firmada, los hechos, las sesiones, el sello, los enlaces y los correos caen en cascada.
      const consents = async (months: number, extra = ''): Promise<void> => {
        const gone = await q.query<{ id: string; studio_id: string }>(
          `DELETE FROM consents c WHERE c.signed_at < $1
             AND NOT EXISTS (SELECT 1 FROM work_sessions w WHERE w.consent_id = c.id AND w.created_at >= $1)
             AND NOT EXISTS (SELECT 1 FROM consent_events e WHERE e.consent_id = c.id AND e.kind = 'reaccion' AND e.at >= $1) ${extra}
           RETURNING id, studio_id`, [cutoff(now, months).toISOString()]);
        add('consentimientos', gone);
        if (gone.length) {
          add('pdfs', await q.query('DELETE FROM consent_pdfs WHERE consent_id = ANY($1::text[]) RETURNING studio_id', [gone.map((g) => g.id)]));
        }
      };
      if (policy.consentimientos !== null) await consents(policy.consentimientos);
      // Quien pidió que se borraran sus datos: aunque no haya plazo configurado, no se guardan más de lo que exige la ley.
      await consents(Math.max(LEGAL_MONTHS, policy.consentimientos ?? 0), 'AND EXISTS (SELECT 1 FROM clients k WHERE k.id = c.client_id AND k.blocked_at > c.signed_at)');
      // Fichas bloqueadas (su dueño pidió que se borraran): se borran en cuanto no queda nada que conservar.
      add('clientes', await q.query('DELETE FROM clients c WHERE c.blocked_at IS NOT NULL AND (c.verified_at IS NULL OR c.verified_at <= c.blocked_at) AND NOT EXISTS (SELECT 1 FROM consents x WHERE x.client_id = c.id) RETURNING studio_id'));
      if (policy.clientes !== null) {
        const before = cutoff(now, policy.clientes).toISOString();
        add('clientes', await q.query(
          `DELETE FROM clients c WHERE c.updated_at < $1 AND NOT EXISTS (SELECT 1 FROM consents x WHERE x.client_id = c.id)
           RETURNING studio_id`, [before]));
      }
      if (policy.correos !== null) {
        add('correos', await q.query('DELETE FROM mails WHERE created_at < $1 RETURNING studio_id', [cutoff(now, policy.correos).toISOString()]));
      }
      if (policy.accesos !== null) {
        add('accesos', await q.query('DELETE FROM access_log WHERE at < $1 RETURNING studio_id', [cutoff(now, policy.accesos).toISOString()]));
      }

      // Lo técnico caducado, con o sin política: no aporta nada y algunos guardan identificadores de sesión.
      const technical = [
        ...await q.query<{ studio_id: string }>('DELETE FROM sessions WHERE expires_at <= $1 RETURNING studio_id', [at]),
        ...await q.query<{ studio_id: string }>('DELETE FROM password_resets WHERE expires_at <= $1 RETURNING studio_id', [at]),
        ...await q.query<{ studio_id: string }>('DELETE FROM copy_links WHERE expires_at <= $1 RETURNING studio_id', [at]),
        // PDF sin consentimiento: una firma que falló justo después de guardar el PDF. Margen de un día.
        ...await q.query<{ studio_id: string }>(
          `DELETE FROM consent_pdfs p WHERE p.created_at < $1 AND NOT EXISTS (SELECT 1 FROM consents c WHERE c.id = p.consent_id)
           RETURNING studio_id`, [new Date(now.getTime() - 86400000).toISOString()]),
      ];
      add('caducados', technical);

      await record(q, counts, at, describePolicy(policy));
      if (opts.dryRun) throw new DryRun(counts);
      return counts;
    });
  } catch (err) {
    if (err instanceof DryRun) return err.counts;
    throw err;
  }
}

async function record(q: Queryable, counts: PurgeCount[], at: string, policy: string): Promise<void> {
  for (const c of counts) {
    await q.query('INSERT INTO purge_log (at, studio_ref, kind, deleted, policy) VALUES ($1,$2,$3,$4,$5)', [at, c.studioId, c.kind, c.deleted, policy]);
  }
}

/** Constancia de los borrados, lo más reciente primero. */
export async function purgeHistory(db: Db, limit = 50): Promise<Array<{ at: string; studioId: string | null; kind: PurgeKind; deleted: number; policy: string }>> {
  const rows = await db.query<{ at: Date | string; studio_ref: string | null; kind: PurgeKind; deleted: number; policy: string }>(
    'SELECT at, studio_ref, kind, deleted, policy FROM purge_log ORDER BY at DESC, id DESC LIMIT $1', [limit]);
  return rows.map((r) => ({ at: new Date(r.at).toISOString(), studioId: r.studio_ref, kind: r.kind, deleted: r.deleted, policy: r.policy }));
}

export const RETENTION_JOB = 'conservación';

/** Ejecución programada: registra la ejecución en job_runs y avisa si falla. Devuelve el total borrado. */
export async function runRetentionJob(
  db: Db, policy: RetentionPolicy, now: Date,
  hooks: { onError?: (err: unknown) => void } = {},
): Promise<number> {
  const [run] = await db.query<{ id: number }>(
    "INSERT INTO job_runs (job, started_at, status) VALUES ($1, $2, 'en_curso') RETURNING id", [RETENTION_JOB, now.toISOString()]);
  try {
    const counts = await purgeExpired(db, policy, now);
    const total = counts.reduce((a, c) => a + c.deleted, 0);
    await db.query("UPDATE job_runs SET status = 'correcta', finished_at = $2, sent = $3 WHERE id = $1", [run?.id, new Date().toISOString(), total]);
    return total;
  } catch (err) {
    await db.query("UPDATE job_runs SET status = 'fallida', finished_at = $2, error = $3 WHERE id = $1",
      [run?.id, new Date().toISOString(), String(err instanceof Error ? err.message : err).slice(0, 300)]).catch(() => {});
    hooks.onError?.(err);
    throw err;
  }
}
