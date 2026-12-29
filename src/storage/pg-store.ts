// Almacenamiento sobre Postgres (AF-8, AF-35). Esquema: migrations/ y docs/esquema.md.
// Cumple las reglas de Store: devuelve copias, todo lo de un estudio se consulta con su studioId
// y las listas van de más reciente a más antiguo.
import type { KeyRing } from '../crypto/keys.js';
import type { Db, Queryable } from '../db/db.js';
import { legacyRecord } from '../domain/legacy.js';
import type { SignedRecord } from '../domain/record.js';
import type {
  AccessEntry, AccessRecord, AnaxAction, AnaxRecord, AnaxUser, BirthdayConfig, Client, Consent, ConsentEvent, ConsentStatus, CopyLink, EventKind, JobRun, Mail,
  PasswordReset, Product, Role, ServiceKey, Signature, StampState, Studio, StudioUser, WorkSession,
} from '../domain/types.js';
import { CONSENT_STATUSES } from '../domain/types.js';
import { APP_TZ, norm, todayIso } from '../domain/util.js';
import { CONTEXT, eventMac, sameMac } from './codec.js';
import { insertPdf } from './pdf-storage.js';
import { ConflictError } from './store.js';
import type {
  ConsentChange, ConsentFilter, ConsentStats, Incident, JobHealth, NewEvent, Page, RegisterFilter, RegisterRow, ServiceHealth, SignedInput, Store, StudioUsage,
} from './store.js';

type Row = Record<string, unknown>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const orNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const json = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));

function toStudio(r: Row): Studio {
  return {
    id: s(r.id), slug: s(r.slug), name: s(r.name), legalName: s(r.legal_name), cif: s(r.cif), authorization: s(r.authorization_no),
    color: s(r.color), services: r.services as ServiceKey[], artists: r.artists as string[], artistServices: r.artist_services as Studio['artistServices'],
    city: s(r.city), address: s(r.address), phone: s(r.phone), email: s(r.email), logo: orNull(r.logo),
    birthday: r.birthday as BirthdayConfig, createdAt: iso(r.created_at), status: r.status as Studio['status'],
    dpa: r.dpa_version ? { version: s(r.dpa_version), acceptedAt: iso(r.dpa_accepted_at), acceptedBy: s(r.dpa_accepted_by) } : null,
    textsApproved: orNull(r.texts_approved), closedAt: isoOrNull(r.closed_at), adultsOnly: r.adults_only === true,
  };
}

function toAccess(r: Row): AccessRecord {
  return {
    studioId: s(r.studio_id), userId: orNull(r.user_id), action: r.action as AccessRecord['action'],
    target: s(r.target), ip: orNull(r.ip), at: iso(r.at), userName: orNull(r.user_name),
  };
}

function toAnaxUser(r: Row): AnaxUser {
  return {
    id: s(r.id), email: s(r.email), name: s(r.name), salt: s(r.salt), passwordHash: s(r.password_hash), passwordUntil: isoOrNull(r.password_until),
    active: r.active === true, createdAt: iso(r.created_at),
  };
}

const toUser = (r: Row): StudioUser => ({ ...toAnaxUser(r), studioId: s(r.studio_id), role: r.role as Role });

function toClient(r: Row): Client {
  return {
    id: s(r.id), studioId: s(r.studio_id), firstName: s(r.first_name), lastName: s(r.last_name),
    dni: s(r.dni), birthDate: s(r.birth_date), email: s(r.email), phone: s(r.phone), address: s(r.address), lang: r.lang as Client['lang'],
    marketing: r.marketing === true, marketingAt: isoOrNull(r.marketing_at),
    marketingSource: (r.marketing_source as Client['marketingSource'] | null) ?? null,
    verifiedAt: isoOrNull(r.verified_at), blockedAt: isoOrNull(r.blocked_at),
    createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
  };
}

function toConsent(r: Row): Consent {
  const checks = r.checks as { marketing?: boolean; images?: boolean };
  return {
    id: s(r.id), studioId: s(r.studio_id), clientId: s(r.client_id), signedAt: iso(r.signed_at),
    schema: Number(r.schema_version) === 1 ? 1 : 2, status: r.status as ConsentStatus,
    service: s(r.service), zone: s(r.zone), artist: s(r.artist), lang: r.lang as Consent['lang'],
    signerName: s(r.signer_name), signerDocument: s(r.signer_document), ageAtSigning: Number(r.age_at_signing),
    represented: (r.represented as Consent['represented'] | null) ?? null,
    permissions: { marketing: checks.marketing === true, images: checks.images === true },
    textsVersion: s(r.consent_version), signHash: s(r.sign_hash),
  };
}

function toMail(r: Row): Mail {
  const mail: Mail = {
    id: s(r.id), studioId: s(r.studio_id), clientId: orNull(r.client_id), consentId: orNull(r.consent_id), kind: r.kind as Mail['kind'],
    manual: r.manual === true, to: s(r.recipient), subject: s(r.subject), html: s(r.html), code: s(r.code),
    validUntil: s(r.valid_until), createdAt: iso(r.created_at), year: Number(r.year), status: r.status as Mail['status'],
  };
  if (r.error) mail.error = s(r.error);
  return mail;
}

/** Condiciones y parámetros de una consulta con filtros opcionales. */
class Where {
  private readonly parts: string[] = [];
  readonly params: unknown[] = [];

  /** Añade una condición; cada «?» es uno de los valores. */
  add(condition: string, ...values: unknown[]): this {
    this.parts.push(condition.replace(/\?/g, () => {
      this.params.push(values.shift());
      return `$${this.params.length}`;
    }));
    return this;
  }
  /** Cada palabra buscada tiene que estar en el texto. */
  words(text: string, q: string | undefined): this {
    for (const word of searchWords(q)) this.add(`strpos(${text}, ?) > 0`, word);
    return this;
  }
  toString(): string {
    return this.parts.join(' AND ');
  }
}

/** Palabras de una búsqueda, sin acentos ni mayúsculas. Como mucho 8. */
export function searchWords(q: string | undefined): string[] {
  return norm(q ?? '').split(/\s+/).filter(Boolean).slice(0, 8);
}

/** Sin los consentimientos (c) de fichas bloqueadas. Los que esa persona firme después sí se ven. */
const NOT_BLOCKED = 'NOT EXISTS (SELECT 1 FROM clients k WHERE k.id = c.client_id AND k.blocked_at > c.signed_at)';

/** Las fichas (k) que no están bloqueadas: ver domain/blocking.ts. */
const OPEN_CLIENT = '(k.blocked_at IS NULL OR k.verified_at > k.blocked_at)';

/** Tamaño y salto de una página, con límites razonables. */
function paging(page = 1, size = 50): { page: number; size: number; offset: number } {
  const p = Number.isInteger(page) && page > 0 ? Math.min(page, 100000) : 1;
  const n = Math.min(Math.max(size, 1), 500);
  return { page: p, size: n, offset: (p - 1) * n };
}

export class PgStore implements Store {
  constructor(private readonly db: Db, private readonly keys: KeyRing) {}

  private async one<T>(map: (r: Row) => T, sql: string, params: unknown[]): Promise<T | null> {
    const [r] = await this.db.query<Row>(sql, params);
    return r ? map(r) : null;
  }
  private async many<T>(map: (r: Row) => T, sql: string, params: unknown[]): Promise<T[]> {
    return (await this.db.query<Row>(sql, params)).map(map);
  }
  private async page<T>(map: (r: Row) => T, q: { select: string; from: string; where: Where; order: string }, wanted: { page?: number | undefined; size?: number | undefined }): Promise<Page<T>> {
    const { page, size, offset } = paging(wanted.page, wanted.size);
    const [count] = await this.db.query<{ n: number | string }>(`SELECT count(*) AS n FROM ${q.from} WHERE ${q.where}`, q.where.params);
    const rows = await this.many(map, `SELECT ${q.select} FROM ${q.from} WHERE ${q.where} ORDER BY ${q.order} LIMIT ${size} OFFSET ${offset}`, q.where.params);
    return { rows, total: Number(count?.n ?? 0), page, size };
  }

  // ── Estudios ──────────────────────────────────────────────────────────────
  async listStudios(): Promise<Studio[]> {
    return this.many(toStudio, 'SELECT * FROM studios ORDER BY created_at, name', []);
  }
  async studioBySlug(slug: string): Promise<Studio | null> {
    return this.one(toStudio, 'SELECT * FROM studios WHERE slug = $1', [slug]);
  }
  async studioById(id: string): Promise<Studio | null> {
    return this.one(toStudio, 'SELECT * FROM studios WHERE id = $1', [id]);
  }
  async saveStudio(st: Studio): Promise<void> {
    await this.db.query(
      `INSERT INTO studios (id, slug, name, color, services, artists, city, address, cif, phone, email, logo, birthday, created_at,
         status, dpa_version, dpa_accepted_at, dpa_accepted_by, closed_at, legal_name, authorization_no, artist_services, adults_only, texts_approved)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
       ON CONFLICT (id) DO UPDATE SET slug = $2, name = $3, color = $4, services = $5, artists = $6, city = $7, address = $8,
         cif = $9, phone = $10, email = $11, logo = $12, birthday = $13, status = $15, dpa_version = $16,
         dpa_accepted_at = $17, dpa_accepted_by = $18, closed_at = $19, legal_name = $20, authorization_no = $21, artist_services = $22,
         adults_only = $23, texts_approved = $24`,
      [st.id, st.slug, st.name, st.color, st.services, st.artists, st.city, st.address, st.cif, st.phone, st.email,
        st.logo, json(st.birthday), st.createdAt, st.status, st.dpa?.version ?? null, st.dpa?.acceptedAt ?? null,
        st.dpa?.acceptedBy ?? null, st.closedAt, st.legalName, st.authorization, json(st.artistServices), st.adultsOnly, st.textsApproved],
    );
  }

  /** Borra un estudio y todos sus datos (AF-32), incluido lo que normalmente no se puede borrar. */
  async deleteStudio(id: string): Promise<void> {
    await this.db.tx(async (q) => {
      await allowPurge(q);
      await q.query('DELETE FROM studios WHERE id = $1', [id]);
    });
  }

  // ── Registro de accesos ───────────────────────────────────────────────────
  async logAccess(e: AccessEntry): Promise<void> {
    await this.db.query('INSERT INTO access_log (studio_id, user_id, action, target, ip, at) VALUES ($1,$2,$3,$4,$5,$6)',
      [e.studioId, e.userId, e.action, e.target, e.ip, new Date().toISOString()]);
  }
  async accessLogFor(studioId: string, target: string, limit = 100): Promise<AccessRecord[]> {
    return this.many(toAccess, `SELECT l.*, u.name AS user_name FROM access_log l LEFT JOIN studio_users u ON u.id = l.user_id
         WHERE l.studio_id = $1 AND l.target = $2 ORDER BY l.at DESC, l.id DESC LIMIT $3`, [studioId, target, limit]);
  }
  async accessLogOf(studioId: string): Promise<AccessRecord[]> {
    return this.many(toAccess, `SELECT l.*, u.name AS user_name FROM access_log l LEFT JOIN studio_users u ON u.id = l.user_id
         WHERE l.studio_id = $1 ORDER BY l.at, l.id`, [studioId]);
  }

  // ── Usuarios del estudio ──────────────────────────────────────────────────
  async userByEmail(email: string): Promise<StudioUser | null> {
    return this.one(toUser, 'SELECT * FROM studio_users WHERE lower(email) = lower($1)', [email.trim()]);
  }
  async userById(studioId: string, id: string): Promise<StudioUser | null> {
    return this.one(toUser, 'SELECT * FROM studio_users WHERE studio_id = $1 AND id = $2', [studioId, id]);
  }
  async usersOf(studioId: string): Promise<StudioUser[]> {
    return this.many(toUser, "SELECT * FROM studio_users WHERE studio_id = $1 ORDER BY role = 'empleado', created_at", [studioId]);
  }
  async saveUser(u: StudioUser): Promise<void> {
    await this.db.query(
      `INSERT INTO studio_users (id, studio_id, email, name, role, salt, password_hash, active, created_at, password_until)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET email = $3, name = $4, role = $5, salt = $6, password_hash = $7, active = $8, password_until = $10
       WHERE studio_users.studio_id = $2`,
      [u.id, u.studioId, u.email.trim().toLowerCase(), u.name, u.role, u.salt, u.passwordHash, u.active, u.createdAt, u.passwordUntil],
    );
  }

  // ── Personas de ANAX ──────────────────────────────────────────────────────
  async anaxUserByEmail(email: string): Promise<AnaxUser | null> {
    return this.one(toAnaxUser, 'SELECT * FROM anax_users WHERE lower(email) = lower($1)', [email.trim()]);
  }
  async anaxUserById(id: string): Promise<AnaxUser | null> {
    return this.one(toAnaxUser, 'SELECT * FROM anax_users WHERE id = $1', [id]);
  }
  async anaxUsers(): Promise<AnaxUser[]> {
    return this.many(toAnaxUser, 'SELECT * FROM anax_users ORDER BY created_at', []);
  }
  async saveAnaxUser(u: AnaxUser): Promise<void> {
    await this.db.query(
      `INSERT INTO anax_users (id, email, name, salt, password_hash, password_until, active, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET email = $2, name = $3, salt = $4, password_hash = $5, password_until = $6, active = $7`,
      [u.id, u.email.trim().toLowerCase(), u.name, u.salt, u.passwordHash, u.passwordUntil, u.active, u.createdAt]);
  }
  async logAnax(e: { studioId: string; userId: string; action: AnaxAction; ip: string | null }): Promise<void> {
    await this.db.query('INSERT INTO anax_log (studio_id, user_id, action, ip, at) VALUES ($1,$2,$3,$4,$5)', [e.studioId, e.userId, e.action, e.ip, new Date().toISOString()]);
  }
  async anaxLogOf(studioId: string): Promise<AnaxRecord[]> {
    return this.many((r) => ({ action: r.action as AnaxAction, userName: s(r.user_name), at: iso(r.at) }),
      'SELECT l.action, l.at, u.name AS user_name FROM anax_log l JOIN anax_users u ON u.id = l.user_id WHERE l.studio_id = $1 ORDER BY l.at DESC, l.id DESC LIMIT 50', [studioId]);
  }

  // ── Resumen de ANAX: solo recuentos y fechas ──────────────────────────────
  async usage(now: Date, { waitingDays }: { waitingDays: number }): Promise<Map<string, StudioUsage>> {
    const rows = await this.db.query<Row>(
      `WITH f AS (
         SELECT studio_id, count(*) FILTER (WHERE d > $2::date - 7) AS week, count(*) FILTER (WHERE d > $2::date - 14 AND d <= $2::date - 7) AS previous,
                count(*) FILTER (WHERE d > $2::date - 30) AS month, count(*) AS total, max(signed_at) AS last_signed,
                count(*) FILTER (WHERE status = 'pendiente' AND d < $2::date - $3::int) AS waiting
           FROM (SELECT c.studio_id, c.status, c.signed_at, (c.signed_at AT TIME ZONE '${APP_TZ}')::date AS d FROM consents c WHERE ${NOT_BLOCKED} AND c.status <> 'anulado') x GROUP BY studio_id
       ), w AS (
         SELECT studio_id, count(DISTINCT (consent_id, session)) AS n FROM work_sessions WHERE created_at > $1::timestamptz - interval '30 days' GROUP BY studio_id
       ), m AS (
         SELECT studio_id, count(*) FILTER (WHERE status = 'enviado') AS sent,
                count(*) FILTER (WHERE status = 'error' AND created_at > $1::timestamptz - interval '7 days' AND NOT EXISTS (
                  SELECT 1 FROM mails r WHERE r.studio_id = m.studio_id AND r.kind = m.kind AND r.status = 'enviado' AND r.created_at > m.created_at
                     AND r.client_id IS NOT DISTINCT FROM m.client_id AND r.consent_id IS NOT DISTINCT FROM m.consent_id)) AS failed
           FROM mails m WHERE created_at > $1::timestamptz - interval '30 days' GROUP BY studio_id
       ), u AS (
         SELECT studio_id, count(*) FILTER (WHERE active) AS people, min(password_until) FILTER (WHERE active AND role = 'dueño') AS owner_until FROM studio_users GROUP BY studio_id
       ), a AS (
         SELECT studio_id, max(at) AS last_use FROM (
           SELECT studio_id, at FROM access_log WHERE user_id IS NOT NULL UNION ALL SELECT studio_id, created_at FROM sessions) y GROUP BY studio_id
       )
       SELECT s.id, f.week, f.previous, f.month, f.total, f.last_signed, f.waiting, w.n AS sessions, m.sent, m.failed, u.people, u.owner_until, a.last_use
         FROM studios s LEFT JOIN f ON f.studio_id = s.id LEFT JOIN w ON w.studio_id = s.id LEFT JOIN m ON m.studio_id = s.id
         LEFT JOIN u ON u.studio_id = s.id LEFT JOIN a ON a.studio_id = s.id`, [now.toISOString(), todayIso(now), waitingDays]);
    const n = (v: unknown): number => Number(v ?? 0);
    return new Map(rows.map((r) => [s(r.id), {
      week: n(r.week), previousWeek: n(r.previous), month: n(r.month), total: n(r.total), lastSigned: isoOrNull(r.last_signed), waiting: n(r.waiting),
      sessions: n(r.sessions), mailsSent: n(r.sent), mailsFailed: n(r.failed), people: n(r.people), lastUse: isoOrNull(r.last_use), ownerUntil: isoOrNull(r.owner_until),
    }]));
  }
  async signedByWeek(now: Date, weeks: number): Promise<number[]> {
    const rows = await this.db.query<Row>(
      `SELECT ($1::date - d) / 7 AS ago, count(*) AS n
         FROM (SELECT (c.signed_at AT TIME ZONE '${APP_TZ}')::date AS d FROM consents c WHERE ${NOT_BLOCKED} AND c.status <> 'anulado') x
        WHERE d <= $1::date AND d > $1::date - $2::int * 7 GROUP BY 1`, [todayIso(now), weeks]);
    const out = Array.from({ length: weeks }, () => 0);
    for (const r of rows) out[weeks - 1 - Number(r.ago)] = Number(r.n);
    return out;
  }
  async jobHealth(): Promise<JobHealth[]> {
    return this.many((r) => ({ job: s(r.job), lastStatus: r.status as JobRun['status'], lastOk: isoOrNull(r.last_ok) }),
      `SELECT DISTINCT ON (j.job) j.job, j.status, (SELECT max(o.finished_at) FROM job_runs o WHERE o.job = j.job AND o.status IN ('correcta', 'con_errores')) AS last_ok
         FROM job_runs j WHERE j.status <> 'en_curso' ORDER BY j.job, j.started_at DESC, j.id DESC`, []);
  }
  async serviceHealth({ stampAttempts }: { stampAttempts: number }): Promise<ServiceHealth> {
    const [r] = await this.db.query<Row>(
      `SELECT (SELECT max(created_at) FROM mails WHERE status = 'enviado') AS last_mail, (SELECT max(created_at) FROM mails WHERE status = 'error') AS last_mail_error,
              (SELECT count(*) FROM consent_stamps WHERE status = 'sellado') AS stamped, (SELECT count(*) FROM consent_stamps WHERE status <> 'sellado' AND attempts >= $1) AS stuck`, [stampAttempts]);
    return { lastMail: isoOrNull(r?.last_mail), lastMailError: isoOrNull(r?.last_mail_error), stamped: Number(r?.stamped ?? 0), stampsStuck: Number(r?.stuck ?? 0) };
  }
  async noteIncident(key: string, title: string, now: Date): Promise<void> {
    await this.db.query(
      `INSERT INTO incidents (day, key, title, last_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (day, key) DO UPDATE SET times = incidents.times + 1, title = $3, last_at = $4`, [todayIso(now), key, title, now.toISOString()]);
    await this.db.query('DELETE FROM incidents WHERE day < $1::date - 90', [todayIso(now)]);
  }
  async incidents(since: Date): Promise<Incident[]> {
    return this.many((r) => ({ key: s(r.key), title: s(r.title), times: Number(r.times), lastAt: iso(r.last_at) }),
      'SELECT key, max(title) AS title, sum(times) AS times, max(last_at) AS last_at FROM incidents WHERE last_at > $1 GROUP BY key ORDER BY max(last_at) DESC', [since.toISOString()]);
  }

  // ── Clientes ──────────────────────────────────────────────────────────────
  async clientById(studioId: string, id: string): Promise<Client | null> {
    return this.one(toClient, 'SELECT * FROM clients WHERE studio_id = $1 AND id = $2', [studioId, id]);
  }
  async clientByDocument(studioId: string, document: string): Promise<Client | null> {
    return this.one(toClient, 'SELECT * FROM clients WHERE studio_id = $1 AND dni = $2', [studioId, document]);
  }
  async clientsOf(studioId: string): Promise<Client[]> {
    return this.many(toClient, 'SELECT * FROM clients WHERE studio_id = $1 ORDER BY created_at DESC', [studioId]);
  }
  async marketingClients(studioId: string): Promise<Client[]> {
    return this.many(toClient, `SELECT * FROM clients k WHERE k.studio_id = $1 AND k.marketing AND k.email <> '' AND ${OPEN_CLIENT} ORDER BY k.created_at`, [studioId]);
  }
  async searchClients(studioId: string, f: { q?: string; page?: number; size?: number; blocked?: boolean }): Promise<Page<Client & { consents: number }>> {
    const where = new Where().add('k.studio_id = ?', studioId)
      .add(f.blocked ? `NOT ${OPEN_CLIENT}` : OPEN_CLIENT)
      .words("firma_norm(concat_ws(' ', k.first_name, k.last_name, k.dni, k.email, k.phone, replace(k.phone, ' ', '')))", f.q);
    return this.page((r) => ({ ...toClient(r), consents: Number(r.consents) }), {
      select: `k.*, (SELECT count(*) FROM consents c WHERE c.client_id = k.id${f.blocked ? '' : ` AND ${NOT_BLOCKED}`}) AS consents`,
      from: 'clients k', where, order: 'firma_norm(k.last_name), firma_norm(k.first_name), k.id',
    }, f);
  }
  async saveClient(c: Client): Promise<void> {
    await insertClient(this.db, c, true);
  }
  async blockClient(studioId: string, id: string, now: Date): Promise<void> {
    const at = now.toISOString();
    await this.db.tx(async (q) => {
      await q.query(`UPDATE clients SET blocked_at = $3, updated_at = $3, marketing_at = CASE WHEN marketing THEN $3 ELSE marketing_at END,
        marketing_source = CASE WHEN marketing THEN 'panel' ELSE marketing_source END, marketing = false WHERE studio_id = $1 AND id = $2`, [studioId, id, at]);
      await q.query('DELETE FROM mails WHERE studio_id = $1 AND client_id = $2', [studioId, id]);
    });
  }
  async deleteClient(studioId: string, id: string): Promise<void> {
    await this.db.tx(async (q) => {
      await allowPurge(q);
      await q.query('DELETE FROM consent_pdfs WHERE studio_id = $1 AND consent_id IN (SELECT c.id FROM consents c WHERE c.studio_id = $1 AND c.client_id = $2)', [studioId, id]);
      await q.query('DELETE FROM clients WHERE studio_id = $1 AND id = $2', [studioId, id]);
    });
  }

  // ── Consentimientos ───────────────────────────────────────────────────────
  async consentById(id: string): Promise<Consent | null> {
    return this.one(toConsent, 'SELECT * FROM consents WHERE id = $1', [id]);
  }
  async consentsOf(studioId: string): Promise<Consent[]> {
    return this.many(toConsent, 'SELECT * FROM consents WHERE studio_id = $1 ORDER BY signed_at DESC, id', [studioId]);
  }
  async consentsOfClient(studioId: string, clientId: string): Promise<Consent[]> {
    return this.many(toConsent, 'SELECT * FROM consents WHERE studio_id = $1 AND client_id = $2 ORDER BY signed_at DESC, id', [studioId, clientId]);
  }
  async searchConsents(studioId: string, f: ConsentFilter): Promise<Page<Consent>> {
    const where = new Where().add('c.studio_id = ?', studioId).add(NOT_BLOCKED);
    if (f.statuses) where.add('c.status = ANY(?::text[])', [...f.statuses]);
    for (const word of searchWords(f.q)) {
      const keys = f.services?.find((x) => x.word === word)?.keys ?? [];
      where.add("(strpos(firma_norm(concat_ws(' ', c.signer_name, c.signer_document, c.zone, c.artist, replace(c.id, 'cs_', 'cs-'))), ?) > 0 OR c.service = ANY(?::text[]))", word, keys);
    }
    return this.page(toConsent, { select: 'c.*', from: 'consents c', where, order: 'c.signed_at DESC, c.id' }, f);
  }
  async consentStats(studioId: string, now = new Date()): Promise<ConsentStats> {
    // Los días, en hora de España: una firma a las 0:30 es de hoy aunque en UTC sea ayer.
    const [r] = await this.db.query<Row>(
      `SELECT count(*) FILTER (WHERE d = $2::date) AS today, count(*) FILTER (WHERE d > $2::date - 7) AS week,
              count(*) FILTER (WHERE d >= date_trunc('month', $2::date)) AS month, count(*) AS total
         FROM (SELECT (c.signed_at AT TIME ZONE '${APP_TZ}')::date AS d FROM consents c WHERE c.studio_id = $1 AND ${NOT_BLOCKED}) x`, [studioId, todayIso(now)]);
    const byStatus = Object.fromEntries(CONSENT_STATUSES.map((k) => [k, 0])) as Record<ConsentStatus, number>;
    for (const x of await this.db.query<Row>(`SELECT c.status, count(*) AS n FROM consents c WHERE c.studio_id = $1 AND ${NOT_BLOCKED} GROUP BY c.status`, [studioId])) byStatus[x.status as ConsentStatus] = Number(x.n);
    return { today: Number(r?.today ?? 0), week: Number(r?.week ?? 0), month: Number(r?.month ?? 0), total: Number(r?.total ?? 0), byStatus };
  }

  async saveSigned(input: SignedInput): Promise<{ consent: Consent; repeated: boolean }> {
    const { consent: c, client } = input;
    return this.db.tx(async (q) => {
      if (input.submission) {
        const [done] = await q.query<Row>('SELECT * FROM consents WHERE studio_id = $1 AND submission_key = $2', [c.studioId, input.submission]);
        if (done) return { consent: toConsent(done), repeated: true };
      }
      await insertClient(q, client, false);
      const [owner] = await q.query<Row>('SELECT id FROM clients WHERE studio_id = $1 AND dni = $2', [c.studioId, client.dni]);
      const consent: Consent = { ...c, clientId: s(owner?.id) };
      const [inserted] = await q.query<Row>(
        `INSERT INTO consents (id, studio_id, client_id, created_at, signed_at, schema_version, status, service, zone, description, artist,
           age_at_signing, checks, consent_version, sign_hash, lang, signer_name, signer_document, represented, submission_key)
         VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,'',$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (studio_id, submission_key) WHERE submission_key IS NOT NULL DO NOTHING RETURNING id`,
        [c.id, c.studioId, consent.clientId, c.signedAt, c.schema, c.status, c.service, c.zone, c.artist, c.ageAtSigning,
          json(c.permissions), c.textsVersion, c.signHash, c.lang, c.signerName, c.signerDocument, c.represented, input.submission]);
      if (!inserted) {
        // El mismo envío, a la vez: gana el primero.
        const [done] = await q.query<Row>('SELECT * FROM consents WHERE studio_id = $1 AND submission_key = $2', [c.studioId, input.submission]);
        if (!done) throw new Error('No se ha podido guardar el consentimiento.');
        return { consent: toConsent(done), repeated: true };
      }
      await q.query('INSERT INTO consent_records (consent_id, studio_id, data) VALUES ($1, $2, $3)',
        [c.id, c.studioId, this.keys.encrypt(input.recordText, CONTEXT.record(c.id))]);
      await insertPdf(q, this.keys, { studioId: c.studioId, consentId: c.id }, input.document, c.signedAt);
      await this.insertEvent(q, c, input.event);
      return { consent, repeated: false };
    });
  }

  async signedRecord(consent: Pick<Consent, 'id' | 'schema'>): Promise<{ record: SignedRecord; text: string | null } | null> {
    if (consent.schema === 2) {
      const [r] = await this.db.query<Row>('SELECT data FROM consent_records WHERE consent_id = $1', [consent.id]);
      if (!r) return null;
      const text = this.keys.decrypt(s(r.data), CONTEXT.record(consent.id)).toString('utf8');
      return { record: JSON.parse(text) as SignedRecord, text };
    }
    const [r] = await this.db.query<Row>('SELECT c.*, h.payload FROM consents c LEFT JOIN consent_health h ON h.consent_id = c.id WHERE c.id = $1', [consent.id]);
    if (!r) return null;
    const [studio, client] = await Promise.all([this.studioById(s(r.studio_id)), this.clientById(s(r.studio_id), s(r.client_id))]);
    if (!studio || !client) return null;
    const payload = orNull(r.payload);
    const health = payload && (payload.startsWith('{') ? payload : this.keys.decrypt(payload, CONTEXT.health(consent.id)).toString('utf8'));
    return {
      text: null,
      record: legacyRecord({
        id: s(r.id), signedAt: iso(r.signed_at), service: s(r.service), zone: s(r.zone), description: s(r.description), artist: s(r.artist),
        ageAtSigning: Number(r.age_at_signing), checks: r.checks as Record<string, boolean>, minor: (r.minor as Record<string, never> | null) ?? null,
        signature: r.signature as Signature, tutorSignature: (r.tutor_signature as Signature | null) ?? null,
        ip: s(r.ip), userAgent: s(r.user_agent), version: s(r.consent_version),
        health: health ? (JSON.parse(health) as { answers: Record<string, boolean>; notes: string }) : null,
      }, studio, client),
    };
  }

  async addEvent(consent: Pick<Consent, 'id' | 'studioId'>, change: ConsentChange): Promise<ConsentEvent> {
    return this.db.tx(async (q) => {
      // El bloqueo de la fila pone en orden los hechos simultáneos de un mismo consentimiento.
      const [row] = await q.query<Row>('SELECT status FROM consents WHERE id = $1 AND studio_id = $2 FOR UPDATE', [consent.id, consent.studioId]);
      if (!row) throw new ConflictError('El consentimiento ya no existe.');
      if (change.from && !change.from.includes(row.status as ConsentStatus)) throw new ConflictError('Alguien ha cambiado este consentimiento mientras lo tenías abierto.');
      const { session: w } = change;
      if (w) {
        const [last] = await q.query<Row>('SELECT COALESCE(max(session), 0) AS s, COALESCE(max(version) FILTER (WHERE session = $2), 0) AS v FROM work_sessions WHERE consent_id = $1', [consent.id, w.session]);
        if (w.version !== Number(last?.v) + 1 || w.session > Number(last?.s) + 1) throw new ConflictError('Alguien ha guardado esta sesión mientras la tenías abierta.');
        await q.query(
          `INSERT INTO work_sessions (consent_id, session, version, studio_id, done_on, applicator, products, data, document, created_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [consent.id, w.session, w.version, consent.studioId, w.date, w.applicator, json(w.products),
            this.keys.encrypt(JSON.stringify({ fields: w.fields, notes: w.notes }), CONTEXT.session(consent.id, w.session, w.version)),
            w.document, w.createdAt, w.createdBy]);
      }
      for (const d of change.documents ?? []) await insertPdf(q, this.keys, { studioId: consent.studioId, consentId: consent.id }, d, change.event.at);
      if (change.client) await insertClient(q, change.client, true);
      if (change.stamp) {
        await q.query(`UPDATE consent_stamps SET status = 'sellado', stamped_at = $2, authority = $3, last_error = NULL, next_attempt_at = NULL, updated_at = $4 WHERE consent_id = $1`,
          [consent.id, change.stamp.stampedAt, change.stamp.authority, change.event.at]);
      }
      if (change.status) await q.query('UPDATE consents SET status = $2 WHERE id = $1', [consent.id, change.status]);
      return this.insertEvent(q, consent, change.event);
    });
  }

  private async insertEvent(q: Queryable, c: Pick<Consent, 'id' | 'studioId'>, e: NewEvent): Promise<ConsentEvent> {
    const [last] = await q.query<Row>('SELECT seq, mac FROM consent_events WHERE consent_id = $1 ORDER BY seq DESC LIMIT 1', [c.id]);
    const row = {
      consentId: c.id, seq: Number(last?.seq ?? 0) + 1, kind: e.kind, at: new Date(e.at).toISOString(),
      userId: e.actor?.userId ?? null, userName: e.actor?.name ?? '', prevMac: s(last?.mac),
      // Tal como se leerá después: sin claves con valor undefined.
      data: JSON.parse(JSON.stringify(e.data)) as Record<string, unknown>,
    };
    await q.query(
      `INSERT INTO consent_events (consent_id, seq, studio_id, kind, at, user_id, user_name, data, prev_mac, mac, mac_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [c.id, row.seq, c.studioId, row.kind, row.at, row.userId, row.userName,
        this.keys.encrypt(JSON.stringify(row.data), CONTEXT.event(c.id, row.seq)), row.prevMac, eventMac(this.keys, row), this.keys.current.id]);
    return { seq: row.seq, kind: row.kind, at: row.at, userId: row.userId, userName: row.userName, data: row.data };
  }

  private toEvent(r: Row): ConsentEvent {
    return {
      seq: Number(r.seq), kind: r.kind as EventKind, at: iso(r.at), userId: orNull(r.user_id), userName: s(r.user_name),
      data: JSON.parse(this.keys.decrypt(s(r.data), CONTEXT.event(s(r.consent_id), Number(r.seq))).toString('utf8')) as Record<string, unknown>,
    };
  }
  async eventsOf(consentId: string): Promise<ConsentEvent[]> {
    return this.many((r) => this.toEvent(r), 'SELECT * FROM consent_events WHERE consent_id = $1 ORDER BY seq', [consentId]);
  }
  async eventsOfKind(studioId: string, kind: EventKind, { limit = 200, blocked = false } = {}): Promise<Array<ConsentEvent & { consentId: string; signerName: string; service: string }>> {
    return this.many((r) => ({ ...this.toEvent(r), consentId: s(r.consent_id), signerName: s(r.signer_name), service: s(r.service) }),
      `SELECT e.*, c.signer_name, c.service FROM consent_events e JOIN consents c ON c.id = e.consent_id
        WHERE e.studio_id = $1 AND e.kind = $2${blocked ? '' : ` AND ${NOT_BLOCKED}`} ORDER BY e.at DESC, e.consent_id LIMIT $3`, [studioId, kind, limit]);
  }
  async brokenEvent(consentId: string): Promise<number | null> {
    let prevMac = '';
    let seq = 0;
    for (const r of await this.db.query<Row>('SELECT * FROM consent_events WHERE consent_id = $1 ORDER BY seq', [consentId])) {
      seq++;
      let event: ConsentEvent;
      try {
        event = this.toEvent(r);
      } catch {
        return seq;
      }
      const mac = eventMac(this.keys, { consentId, ...event, prevMac }, s(r.mac_key));
      if (event.seq !== seq || s(r.prev_mac) !== prevMac || !sameMac(s(r.mac), mac)) return seq;
      prevMac = s(r.mac);
    }
    return null;
  }

  // ── Sesiones y libro de registro ──────────────────────────────────────────
  private toSession(r: Row): WorkSession {
    const consentId = s(r.consent_id);
    const stored = s(r.data);
    const text = stored.startsWith('{') ? stored : this.keys.decrypt(stored, CONTEXT.session(consentId, Number(r.session), Number(r.version))).toString('utf8');
    const { fields, notes } = JSON.parse(text) as Pick<WorkSession, 'fields' | 'notes'>;
    return {
      consentId, session: Number(r.session), version: Number(r.version), date: s(r.done_on), applicator: s(r.applicator),
      products: r.products as Product[], fields, notes, document: orNull(r.document), createdAt: iso(r.created_at), createdBy: s(r.created_by),
    };
  }
  async sessionsOf(consentId: string): Promise<WorkSession[]> {
    return this.many((r) => this.toSession(r), 'SELECT * FROM work_sessions WHERE consent_id = $1 ORDER BY session, version', [consentId]);
  }
  async register(studioId: string, f: RegisterFilter): Promise<Page<RegisterRow>> {
    const where = new Where().add('w.studio_id = ?', studioId)
      .add('NOT EXISTS (SELECT 1 FROM work_sessions x WHERE x.consent_id = w.consent_id AND x.session = w.session AND x.version > w.version)');
    if (!f.blocked) where.add(NOT_BLOCKED);
    if (f.from) where.add('w.done_on >= ?::date', f.from);
    if (f.to) where.add('w.done_on <= ?::date', f.to);
    where.words(`firma_norm(concat_ws(' ', c.signer_name, c.signer_document, w.applicator,
      (SELECT string_agg(e.value, ' ') FROM jsonb_array_elements(w.products) p, jsonb_each_text(p) e)))`, f.q);
    return this.page((r) => ({
      ...this.toSession(r), service: s(r.service), signerName: s(r.signer_name), signerDocument: s(r.signer_document),
      clientId: s(r.client_id), status: r.status as ConsentStatus,
    }), {
      select: 'w.*, c.service, c.signer_name, c.signer_document, c.client_id, c.status',
      from: 'work_sessions w JOIN consents c ON c.id = w.consent_id', where, order: 'w.done_on DESC, w.created_at DESC, w.consent_id',
    }, f);
  }
  async recentProducts(studioId: string, service: string, limit = 40): Promise<Product[]> {
    return this.many((r) => r.product as Product,
      `SELECT p AS product, max(w.created_at) AS last FROM work_sessions w JOIN consents c ON c.id = w.consent_id, jsonb_array_elements(w.products) p
        WHERE w.studio_id = $1 AND c.service = $2 GROUP BY p ORDER BY last DESC LIMIT $3`, [studioId, service, limit]);
  }

  // ── Sello de tiempo ───────────────────────────────────────────────────────
  async stampOf(consentId: string): Promise<StampState | null> {
    return this.one((r) => ({
      consentId: s(r.consent_id), status: r.status as StampState['status'], attempts: Number(r.attempts),
      stampedAt: isoOrNull(r.stamped_at), authority: orNull(r.authority), lastError: orNull(r.last_error),
    }), 'SELECT * FROM consent_stamps WHERE consent_id = $1', [consentId]);
  }
  async claimStamp(now: Date, opts: { maxAttempts: number; staleBefore: Date }): Promise<{ consent: Consent; attempt: number } | null> {
    const at = now.toISOString();
    const stale = opts.staleBefore.toISOString();
    // Toca reintentarlo, o se quedó a medias por un reinicio.
    const due = (max: string, moment: string, before: string): string =>
      `t.attempts < ${max} AND ((t.status = 'error' AND t.next_attempt_at <= ${moment}) OR (t.status = 'pendiente' AND t.claimed_at < ${before}))`;
    for (;;) {
      const claim = await this.db.tx(async (q) => {
        const [c] = await q.query<Row>(
          `SELECT c.* FROM consents c LEFT JOIN consent_stamps t ON t.consent_id = c.id
            WHERE c.schema_version = 2 AND (t.consent_id IS NULL OR (${due('$2', '$1', '$3')}))
            ORDER BY c.signed_at DESC LIMIT 1 FOR UPDATE OF c SKIP LOCKED`, [at, opts.maxAttempts, stale]);
        if (!c) return { done: true } as const;
        // Se vuelve a mirar al reservar: otra instancia puede haberlo cogido y soltado entre la búsqueda y el bloqueo.
        const [r] = await q.query<Row>(
          `INSERT INTO consent_stamps AS t (consent_id, studio_id, status, attempts, claimed_at, updated_at) VALUES ($1, $2, 'pendiente', 1, $3, $3)
           ON CONFLICT (consent_id) DO UPDATE SET status = 'pendiente', attempts = t.attempts + 1, claimed_at = $3, next_attempt_at = NULL, updated_at = $3
             WHERE ${due('$4', '$3', '$5')}
           RETURNING attempts`, [c.id, c.studio_id, at, opts.maxAttempts, stale]);
        return { done: false, taken: r ? { consent: toConsent(c), attempt: Number(r.attempts) } : null } as const;
      });
      if (claim.done) return null;
      if (claim.taken) return claim.taken;
    }
  }
  async failStamp(consentId: string, r: { error: string; nextAttemptAt: Date | null }, now: Date): Promise<void> {
    await this.db.query("UPDATE consent_stamps SET status = 'error', last_error = $2, next_attempt_at = $3, updated_at = $4 WHERE consent_id = $1 AND status <> 'sellado'",
      [consentId, r.error.slice(0, 300), r.nextAttemptAt?.toISOString() ?? null, now.toISOString()]);
  }
  async stampCounts(): Promise<Record<StampState['status'] | 'sin_pedir', number>> {
    const rows = await this.db.query<{ status: StampState['status'] | 'sin_pedir'; n: number | string }>(
      `SELECT COALESCE(t.status, 'sin_pedir') AS status, count(*) AS n FROM consents c LEFT JOIN consent_stamps t ON t.consent_id = c.id
        WHERE c.schema_version = 2 GROUP BY 1`);
    return { sellado: 0, pendiente: 0, error: 0, sin_pedir: 0, ...Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])) };
  }
  async retryStamps(now: Date): Promise<number> {
    const rows = await this.db.query(
      "UPDATE consent_stamps SET attempts = 0, next_attempt_at = $1, updated_at = $1 WHERE status = 'error' RETURNING consent_id", [now.toISOString()]);
    return rows.length;
  }

  // ── Correos ───────────────────────────────────────────────────────────────
  async mailById(studioId: string, id: string): Promise<Mail | null> {
    return this.one(toMail, 'SELECT * FROM mails WHERE studio_id = $1 AND id = $2', [studioId, id]);
  }
  async mailsOf(studioId: string, page: { page?: number; size?: number } = {}): Promise<Page<Mail>> {
    return this.page(toMail, { select: '*', from: 'mails', where: new Where().add('studio_id = ?', studioId), order: 'created_at DESC, id' }, page);
  }
  async mailsOfClient(studioId: string, clientId: string): Promise<Mail[]> {
    return this.many(toMail, 'SELECT * FROM mails WHERE studio_id = $1 AND client_id = $2 ORDER BY created_at DESC, id', [studioId, clientId]);
  }
  async mailsOfConsent(studioId: string, consentId: string): Promise<Mail[]> {
    return this.many(toMail, 'SELECT * FROM mails WHERE studio_id = $1 AND consent_id = $2 ORDER BY created_at DESC, id', [studioId, consentId]);
  }
  async saveMail(m: Mail): Promise<void> {
    await this.db.query(
      `INSERT INTO mails (id, studio_id, client_id, kind, manual, recipient, subject, html, code, valid_until, created_at, year, status, error, consent_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) DO UPDATE SET status = $13, error = $14 WHERE mails.studio_id = $2`,
      [m.id, m.studioId, m.clientId, m.kind, m.manual, m.to, m.subject, m.html, m.code, m.validUntil || null,
        m.createdAt, m.year, m.status, m.error ?? null, m.consentId ?? null],
    );
  }
  async birthdaysSent(studioId: string, year: number): Promise<number> {
    const [r] = await this.db.query<{ n: number | string }>("SELECT count(*) AS n FROM birthday_sends WHERE studio_id = $1 AND year = $2 AND status = 'enviado'", [studioId, year]);
    return Number(r?.n ?? 0);
  }
  async claimBirthday(c: { studioId: string; clientId: string; year: number }, now: Date, opts: { maxAttempts: number; staleBefore: Date }): Promise<number | null> {
    // Una sola sentencia: con varias instancias, Postgres bloquea la fila y la segunda ya ve la reserva de la primera.
    const rows = await this.db.query<{ attempts: number }>(
      `INSERT INTO birthday_sends (client_id, year, studio_id, status, attempts, claimed_at, updated_at)
       VALUES ($1, $2, $3, 'pendiente', 1, $4, $4)
       ON CONFLICT (client_id, year) DO UPDATE SET status = 'pendiente', attempts = birthday_sends.attempts + 1,
         claimed_at = $4, updated_at = $4, next_attempt_at = NULL
       WHERE birthday_sends.attempts < $5 AND (
         (birthday_sends.status = 'error' AND birthday_sends.next_attempt_at IS NOT NULL AND birthday_sends.next_attempt_at <= $4)
         OR (birthday_sends.status = 'pendiente' AND birthday_sends.claimed_at < $6))
       RETURNING attempts`,
      [c.clientId, c.year, c.studioId, now.toISOString(), opts.maxAttempts, opts.staleBefore.toISOString()]);
    return rows[0] ? Number(rows[0].attempts) : null;
  }
  async finishBirthday(clientId: string, year: number, r: { status: 'enviado' | 'error'; mailId: string | null; error?: string; nextAttemptAt?: Date | null }, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE birthday_sends SET status = $3, mail_id = $4, last_error = $5, next_attempt_at = $6, updated_at = $7
       WHERE client_id = $1 AND year = $2`,
      [clientId, year, r.status, r.mailId, r.error ?? null, r.nextAttemptAt ? r.nextAttemptAt.toISOString() : null, now.toISOString()]);
  }

  // ── Enlaces ───────────────────────────────────────────────────────────────
  async saveCopyLink(l: CopyLink): Promise<void> {
    await this.db.query('INSERT INTO copy_links (token_hash, studio_id, consent_id, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [l.tokenHash, l.studioId, l.consentId, l.createdAt, l.expiresAt]);
  }
  async copyLinkByHash(tokenHash: string): Promise<CopyLink | null> {
    return this.one((r) => ({
      tokenHash: s(r.token_hash), studioId: s(r.studio_id), consentId: s(r.consent_id), createdAt: iso(r.created_at), expiresAt: iso(r.expires_at),
    }), 'SELECT * FROM copy_links WHERE token_hash = $1', [tokenHash]);
  }
  async expireCopyLinks(studioId: string, consentId: string, now: Date): Promise<void> {
    await this.db.query('UPDATE copy_links SET expires_at = $3 WHERE studio_id = $1 AND consent_id = $2 AND expires_at > $3', [studioId, consentId, now.toISOString()]);
  }
  async savePasswordReset(r: PasswordReset): Promise<void> {
    await this.db.query('INSERT INTO password_resets (token_hash, studio_id, user_id, created_at, expires_at, used_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [r.tokenHash, r.studioId, r.userId, r.createdAt, r.expiresAt, r.usedAt]);
  }
  async passwordResetByHash(tokenHash: string): Promise<PasswordReset | null> {
    return this.one((r) => ({
      tokenHash: s(r.token_hash), studioId: s(r.studio_id), userId: s(r.user_id), createdAt: iso(r.created_at),
      expiresAt: iso(r.expires_at), usedAt: isoOrNull(r.used_at),
    }), 'SELECT * FROM password_resets WHERE token_hash = $1', [tokenHash]);
  }
  async usePasswordResets(userId: string, now: Date): Promise<void> {
    await this.db.query('UPDATE password_resets SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL', [userId, now.toISOString()]);
  }

  // ── Tareas programadas ────────────────────────────────────────────────────
  async startJobRun(job: string, now: Date): Promise<number> {
    const rows = await this.db.query<{ id: number | string }>(
      "INSERT INTO job_runs (job, started_at, status) VALUES ($1, $2, 'en_curso') RETURNING id", [job, now.toISOString()]);
    return Number(rows[0]?.id);
  }
  async finishJobRun(id: number, r: { status: JobRun['status']; sent: number; errors: number; error?: string | null }, now: Date): Promise<void> {
    await this.db.query('UPDATE job_runs SET finished_at = $2, status = $3, sent = $4, errors = $5, error = $6 WHERE id = $1',
      [id, now.toISOString(), r.status, r.sent, r.errors, r.error ?? null]);
  }
  async lastJobRun(job: string): Promise<JobRun | null> {
    return this.one((r) => ({
      id: Number(r.id), job: s(r.job), startedAt: iso(r.started_at), finishedAt: isoOrNull(r.finished_at),
      status: r.status as JobRun['status'], sent: Number(r.sent), errors: Number(r.errors), error: orNull(r.error),
    }), 'SELECT * FROM job_runs WHERE job = $1 ORDER BY started_at DESC, id DESC LIMIT 1', [job]);
  }
  async lastErasure(): Promise<string | null> {
    const [r] = await this.db.query<Row>("SELECT max(at) AS at FROM access_log WHERE action IN ('suprimir_cliente', 'bloquear_cliente')");
    return isoOrNull(r?.at);
  }
  async purgeJobRuns(before: Date): Promise<void> {
    await this.db.query('DELETE FROM job_runs WHERE started_at < $1', [before.toISOString()]);
  }

  async ping(): Promise<void> {
    await this.db.query('SELECT 1');
  }
  async reset(): Promise<void> {
    await this.db.exec('TRUNCATE studios, job_runs, incidents, anax_users CASCADE');
  }
}

/** Permite borrar, solo en esta transacción, lo que los disparadores protegen. */
export async function allowPurge(q: Queryable): Promise<void> {
  await q.query("SELECT set_config('firma.purga_registro', 'on', true)");
}

async function insertClient(q: Queryable, c: Client, update: boolean): Promise<void> {
  await q.query(
    `INSERT INTO clients (id, studio_id, first_name, last_name, dni, birth_date, email, phone, address, marketing, marketing_at, created_at, updated_at,
       marketing_source, lang, verified_at, blocked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     ${update ? `ON CONFLICT (id) DO UPDATE SET first_name = $3, last_name = $4, dni = $5, birth_date = $6, email = $7, phone = $8,
       address = $9, marketing = $10, marketing_at = $11, updated_at = $13, marketing_source = $14, lang = $15, verified_at = $16, blocked_at = $17
     WHERE clients.studio_id = $2` : 'ON CONFLICT (studio_id, dni) DO NOTHING'}`,
    [c.id, c.studioId, c.firstName, c.lastName, c.dni, c.birthDate, c.email, c.phone, c.address, c.marketing,
      c.marketingAt, c.createdAt, c.updatedAt, c.marketingSource, c.lang, c.verifiedAt, c.blockedAt],
  );
}
