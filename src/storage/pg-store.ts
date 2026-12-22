// Almacenamiento sobre Postgres (AF-8). Esquema: migrations/ y docs/esquema.md.
// Cumple las reglas de Store: devuelve copias, todo lo de un estudio se consulta con su studioId
// y las listas van de más reciente a más antiguo.
import { KeyRing } from '../crypto/keys.js';
import type { Db, Queryable } from '../db/db.js';
import type { AccessEntry, AccessRecord, Annex, BirthdayConfig, Checks, Client, Consent, CopyLink, HealthAnswers, JobRun, PasswordReset, Ink, Mail, MinorData, Role, ServiceKey, Signature, Studio, StudioUser } from '../domain/types.js';
import type { Store } from './store.js';

/** Cómo se guardan los datos de salud. consentId liga el dato a su consentimiento. */
export interface HealthCodec {
  encode(plain: string, consentId: string): string;
  decode(stored: string, consentId: string): string;
}

/** Sin cifrar: solo para pruebas del propio almacenamiento. La app usa encryptedHealth (AF-9). */
export const plainHealth: HealthCodec = { encode: (s) => s, decode: (s) => s };

/** AES-256-GCM con las claves de DATA_KEYS; el id del consentimiento va como dato autenticado. */
export function encryptedHealth(ring: KeyRing): HealthCodec {
  return {
    encode: (plain, consentId) => ring.encrypt(plain, `salud:${consentId}`),
    decode: (stored, consentId) => ring.decrypt(stored, `salud:${consentId}`).toString('utf8'),
  };
}

/**
 * Vuelve a cifrar con la clave vigente todo lo cifrado con otra clave (o guardado en claro antes de AF-9).
 * Devuelve cuántas filas ha cambiado. Ver docs/claves.md.
 */
export async function reencryptHealth(db: Db, ring: KeyRing): Promise<number> {
  const codec = encryptedHealth(ring);
  const rows = await db.query<{ consent_id: string; payload: string }>('SELECT consent_id, payload FROM consent_health');
  let changed = 0;
  for (const r of rows) {
    const plain = r.payload.startsWith('{') ? r.payload : null;
    if (!plain && KeyRing.keyIdOf(r.payload) === ring.current.id) continue;
    const clear = plain ?? codec.decode(r.payload, r.consent_id);
    await db.query('UPDATE consent_health SET payload = $2 WHERE consent_id = $1', [r.consent_id, codec.encode(clear, r.consent_id)]);
    changed++;
  }
  return changed;
}

type Row = Record<string, unknown>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const json = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));

function toStudio(r: Row): Studio {
  return {
    id: s(r.id), slug: s(r.slug), name: s(r.name), color: s(r.color),
    services: r.services as ServiceKey[], artists: r.artists as string[],
    city: s(r.city), address: s(r.address), cif: s(r.cif), phone: s(r.phone), email: s(r.email),
    logo: (r.logo as string | null) ?? null,
    birthday: r.birthday as BirthdayConfig, createdAt: iso(r.created_at),
    status: (r.status as Studio['status'] | undefined) ?? 'activo',
    dpa: r.dpa_version ? { version: s(r.dpa_version), acceptedAt: iso(r.dpa_accepted_at), acceptedBy: s(r.dpa_accepted_by) } : null,
    closedAt: isoOrNull(r.closed_at),
  };
}

function toUser(r: Row): StudioUser {
  return {
    id: s(r.id), studioId: s(r.studio_id), email: s(r.email), name: s(r.name), role: r.role as Role,
    salt: s(r.salt), passwordHash: s(r.password_hash), active: r.active === true, createdAt: iso(r.created_at),
  };
}

function toClient(r: Row): Client {
  return {
    id: s(r.id), studioId: s(r.studio_id), firstName: s(r.first_name), lastName: s(r.last_name),
    dni: s(r.dni), birthDate: s(r.birth_date), email: s(r.email), phone: s(r.phone), address: s(r.address),
    marketing: r.marketing === true, marketingAt: isoOrNull(r.marketing_at),
    marketingSource: (r.marketing_source as Client['marketingSource'] | null) ?? null,
    createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
  };
}

function toMail(r: Row): Mail {
  const mail: Mail = {
    id: s(r.id), studioId: s(r.studio_id), clientId: (r.client_id as string | null) ?? null, consentId: (r.consent_id as string | null) ?? null, kind: r.kind as Mail['kind'],
    manual: r.manual === true, to: s(r.recipient), subject: s(r.subject), html: s(r.html), code: s(r.code),
    validUntil: s(r.valid_until), createdAt: iso(r.created_at), year: Number(r.year),
    status: r.status as Mail['status'],
  };
  if (r.error) mail.error = s(r.error);
  return mail;
}

const CONSENT_SELECT = `
  SELECT c.*, h.payload AS health_payload,
         a.inks AS annex_inks, a.needles AS annex_needles, a.notes AS annex_notes,
         a.applicator AS annex_applicator, a.updated_at AS annex_updated_at
    FROM consents c
    LEFT JOIN consent_health h ON h.consent_id = c.id
    LEFT JOIN LATERAL (
      SELECT * FROM consent_annexes x WHERE x.consent_id = c.id ORDER BY x.pdf_version DESC LIMIT 1
    ) a ON true`;

export class PgStore implements Store {
  constructor(private readonly db: Db, private readonly health: HealthCodec) {}

  private toConsent(r: Row): Consent {
    const payload = r.health_payload ? (JSON.parse(this.health.decode(s(r.health_payload), s(r.id))) as { answers: HealthAnswers; notes: string }) : null;
    const annex: Annex | null = r.annex_updated_at
      ? { inks: r.annex_inks as Ink[], needles: s(r.annex_needles), notes: s(r.annex_notes), applicator: s(r.annex_applicator), updatedAt: iso(r.annex_updated_at) }
      : null;
    return {
      id: s(r.id), studioId: s(r.studio_id), clientId: s(r.client_id), createdAt: iso(r.created_at),
      service: r.service as ServiceKey, zone: s(r.zone), description: s(r.description), artist: s(r.artist),
      ageAtSigning: Number(r.age_at_signing),
      health: payload?.answers ?? {}, healthNotes: payload?.notes ?? '',
      checks: r.checks as Checks, minor: (r.minor as MinorData | null) ?? null,
      signature: r.signature as Signature, tutorSignature: (r.tutor_signature as Signature | null) ?? null,
      annex, publicToken: s(r.public_token),
      evidence: {
        signedAt: iso(r.signed_at), ip: s(r.ip), userAgent: s(r.user_agent),
        consentVersion: s(r.consent_version), signHash: s(r.sign_hash),
      },
      pdfVersion: Number(r.pdf_version), pdfFile: s(r.pdf_file), pdfHash: s(r.pdf_hash),
    };
  }

  // ── Estudios ──────────────────────────────────────────────────────────────
  async listStudios(): Promise<Studio[]> {
    return (await this.db.query<Row>('SELECT * FROM studios ORDER BY created_at, name')).map(toStudio);
  }
  async studioBySlug(slug: string): Promise<Studio | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM studios WHERE slug = $1', [slug]);
    return r ? toStudio(r) : null;
  }
  async studioById(id: string): Promise<Studio | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM studios WHERE id = $1', [id]);
    return r ? toStudio(r) : null;
  }
  async saveStudio(st: Studio): Promise<void> {
    await this.db.query(
      `INSERT INTO studios (id, slug, name, color, services, artists, city, address, cif, phone, email, logo, birthday, created_at,
         status, dpa_version, dpa_accepted_at, dpa_accepted_by, closed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (id) DO UPDATE SET slug = $2, name = $3, color = $4, services = $5, artists = $6, city = $7, address = $8,
         cif = $9, phone = $10, email = $11, logo = $12, birthday = $13, status = $15, dpa_version = $16,
         dpa_accepted_at = $17, dpa_accepted_by = $18, closed_at = $19`,
      [st.id, st.slug, st.name, st.color, st.services, st.artists, st.city, st.address, st.cif, st.phone, st.email,
        st.logo, json(st.birthday), st.createdAt, st.status, st.dpa?.version ?? null, st.dpa?.acceptedAt ?? null,
        st.dpa?.acceptedBy ?? null, st.closedAt],
    );
  }

  /**
   * Borra un estudio y todos sus datos (AF-32), también su registro de accesos: es la única purga que permite
   * el disparador de access_log, y solo dentro de esta transacción.
   */
  async deleteStudio(id: string): Promise<void> {
    await this.db.tx(async (q) => {
      await q.query("SELECT set_config('firma.purga_registro', 'on', true)");
      await q.query('DELETE FROM studios WHERE id = $1', [id]);
    });
  }

  // ── Registro de accesos ───────────────────────────────────────────────────
  async logAccess(e: AccessEntry): Promise<void> {
    await this.db.query('INSERT INTO access_log (studio_id, user_id, action, target, ip, at) VALUES ($1,$2,$3,$4,$5,$6)',
      [e.studioId, e.userId, e.action, e.target, e.ip, new Date().toISOString()]);
  }
  async accessLogFor(studioId: string, target: string, limit = 100): Promise<AccessRecord[]> {
    const rows = await this.db.query<Row>(
      `SELECT l.*, u.name AS user_name FROM access_log l LEFT JOIN studio_users u ON u.id = l.user_id
       WHERE l.studio_id = $1 AND l.target = $2 ORDER BY l.at DESC, l.id DESC LIMIT $3`, [studioId, target, limit]);
    return rows.map((r) => ({
      studioId: s(r.studio_id), userId: (r.user_id as string | null) ?? null, action: r.action as AccessRecord['action'],
      target: s(r.target), ip: (r.ip as string | null) ?? null, at: iso(r.at), userName: (r.user_name as string | null) ?? null,
    }));
  }

  // ── Usuarios del estudio ──────────────────────────────────────────────────
  async userByEmail(email: string): Promise<StudioUser | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM studio_users WHERE lower(email) = lower($1)', [email.trim()]);
    return r ? toUser(r) : null;
  }
  async userById(studioId: string, id: string): Promise<StudioUser | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM studio_users WHERE studio_id = $1 AND id = $2', [studioId, id]);
    return r ? toUser(r) : null;
  }
  async usersOf(studioId: string): Promise<StudioUser[]> {
    return (await this.db.query<Row>("SELECT * FROM studio_users WHERE studio_id = $1 ORDER BY role = 'empleado', created_at", [studioId])).map(toUser);
  }
  async saveUser(u: StudioUser): Promise<void> {
    await this.db.query(
      `INSERT INTO studio_users (id, studio_id, email, name, role, salt, password_hash, active, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO UPDATE SET email = $3, name = $4, role = $5, salt = $6, password_hash = $7, active = $8
       WHERE studio_users.studio_id = $2`,
      [u.id, u.studioId, u.email.trim().toLowerCase(), u.name, u.role, u.salt, u.passwordHash, u.active, u.createdAt],
    );
  }

  // ── Clientes ──────────────────────────────────────────────────────────────
  async clientById(studioId: string, id: string): Promise<Client | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM clients WHERE studio_id = $1 AND id = $2', [studioId, id]);
    return r ? toClient(r) : null;
  }
  async clientByDni(studioId: string, dni: string): Promise<Client | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM clients WHERE studio_id = $1 AND dni = $2', [studioId, dni]);
    return r ? toClient(r) : null;
  }
  async clientsOf(studioId: string): Promise<Client[]> {
    return (await this.db.query<Row>('SELECT * FROM clients WHERE studio_id = $1 ORDER BY created_at DESC', [studioId])).map(toClient);
  }
  async saveClient(c: Client): Promise<void> {
    await this.db.query(
      `INSERT INTO clients (id, studio_id, first_name, last_name, dni, birth_date, email, phone, address, marketing, marketing_at, created_at, updated_at, marketing_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO UPDATE SET first_name = $3, last_name = $4, dni = $5, birth_date = $6, email = $7, phone = $8,
         address = $9, marketing = $10, marketing_at = $11, updated_at = $13, marketing_source = $14
       WHERE clients.studio_id = $2`,
      [c.id, c.studioId, c.firstName, c.lastName, c.dni, c.birthDate, c.email, c.phone, c.address, c.marketing,
        c.marketingAt, c.createdAt, c.updatedAt, c.marketingSource],
    );
  }

  // ── Consentimientos ───────────────────────────────────────────────────────
  async consentById(id: string): Promise<Consent | null> {
    const [r] = await this.db.query<Row>(`${CONSENT_SELECT} WHERE c.id = $1`, [id]);
    return r ? this.toConsent(r) : null;
  }
  async consentsOf(studioId: string): Promise<Consent[]> {
    return (await this.db.query<Row>(`${CONSENT_SELECT} WHERE c.studio_id = $1 ORDER BY c.created_at DESC`, [studioId])).map((r) => this.toConsent(r));
  }
  async consentsOfClient(studioId: string, clientId: string): Promise<Consent[]> {
    return (await this.db.query<Row>(`${CONSENT_SELECT} WHERE c.studio_id = $1 AND c.client_id = $2 ORDER BY c.created_at DESC`, [studioId, clientId]))
      .map((r) => this.toConsent(r));
  }

  /**
   * Guarda un consentimiento. La primera vez inserta todo; después solo pueden cambiar el PDF vigente
   * y el anexo (lo firmado está protegido además por un disparador de la base de datos).
   */
  async saveConsent(c: Consent): Promise<void> {
    await this.db.tx(async (q: Queryable) => {
      const ev = c.evidence;
      await q.query(
        `INSERT INTO consents (id, studio_id, client_id, created_at, service, zone, description, artist, age_at_signing, checks, minor,
           signature, tutor_signature, public_token, signed_at, ip, user_agent, consent_version, sign_hash, pdf_version, pdf_file, pdf_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO UPDATE SET pdf_version = $20, pdf_file = $21, pdf_hash = $22 WHERE consents.studio_id = $2`,
        [c.id, c.studioId, c.clientId, c.createdAt, c.service, c.zone, c.description, c.artist, c.ageAtSigning,
          json(c.checks), json(c.minor), json(c.signature), json(c.tutorSignature), c.publicToken,
          ev.signedAt, ev.ip, ev.userAgent, ev.consentVersion, ev.signHash, c.pdfVersion, c.pdfFile, c.pdfHash],
      );
      await q.query(
        'INSERT INTO consent_health (consent_id, studio_id, payload) VALUES ($1, $2, $3) ON CONFLICT (consent_id) DO NOTHING',
        [c.id, c.studioId, this.health.encode(JSON.stringify({ answers: c.health, notes: c.healthNotes }), c.id)],
      );
      if (c.annex) {
        const a = c.annex;
        await q.query(
          `INSERT INTO consent_annexes (consent_id, pdf_version, studio_id, inks, needles, notes, applicator, updated_at, pdf_hash)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (consent_id, pdf_version) DO UPDATE SET inks = $4, needles = $5, notes = $6, applicator = $7, updated_at = $8, pdf_hash = $9`,
          [c.id, c.pdfVersion, c.studioId, json(a.inks), a.needles, a.notes, a.applicator, a.updatedAt, c.pdfHash],
        );
      }
    });
  }

  // ── Correos ───────────────────────────────────────────────────────────────
  async mailById(studioId: string, id: string): Promise<Mail | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM mails WHERE studio_id = $1 AND id = $2', [studioId, id]);
    return r ? toMail(r) : null;
  }
  async mailsOf(studioId: string): Promise<Mail[]> {
    return (await this.db.query<Row>('SELECT * FROM mails WHERE studio_id = $1 ORDER BY created_at DESC', [studioId])).map(toMail);
  }
  async birthdayMailSent(clientId: string, year: number): Promise<boolean> {
    const rows = await this.db.query<Row>(
      "SELECT 1 FROM mails WHERE client_id = $1 AND year = $2 AND kind = 'cumpleaños' AND NOT manual LIMIT 1", [clientId, year]);
    return rows.length > 0;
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

  async mailsOfConsent(studioId: string, consentId: string): Promise<Mail[]> {
    return (await this.db.query<Row>('SELECT * FROM mails WHERE studio_id = $1 AND consent_id = $2 ORDER BY created_at DESC', [studioId, consentId])).map(toMail);
  }

  async saveCopyLink(l: CopyLink): Promise<void> {
    await this.db.query(
      'INSERT INTO copy_links (token_hash, studio_id, consent_id, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [l.tokenHash, l.studioId, l.consentId, l.createdAt, l.expiresAt],
    );
  }

  async copyLinkByHash(tokenHash: string): Promise<CopyLink | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM copy_links WHERE token_hash = $1', [tokenHash]);
    return r ? { tokenHash: s(r.token_hash), studioId: s(r.studio_id), consentId: s(r.consent_id), createdAt: iso(r.created_at), expiresAt: iso(r.expires_at) } : null;
  }

  async savePasswordReset(r: PasswordReset): Promise<void> {
    await this.db.query(
      'INSERT INTO password_resets (token_hash, studio_id, user_id, created_at, expires_at, used_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [r.tokenHash, r.studioId, r.userId, r.createdAt, r.expiresAt, r.usedAt],
    );
  }

  async passwordResetByHash(tokenHash: string): Promise<PasswordReset | null> {
    const [r] = await this.db.query<Row>('SELECT * FROM password_resets WHERE token_hash = $1', [tokenHash]);
    return r ? {
      tokenHash: s(r.token_hash), studioId: s(r.studio_id), userId: s(r.user_id), createdAt: iso(r.created_at),
      expiresAt: iso(r.expires_at), usedAt: r.used_at ? iso(r.used_at) : null,
    } : null;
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
    const [r] = await this.db.query<Row>('SELECT * FROM job_runs WHERE job = $1 ORDER BY started_at DESC, id DESC LIMIT 1', [job]);
    return r ? {
      id: Number(r.id), job: s(r.job), startedAt: iso(r.started_at), finishedAt: isoOrNull(r.finished_at),
      status: r.status as JobRun['status'], sent: Number(r.sent), errors: Number(r.errors), error: (r.error as string | null) ?? null,
    } : null;
  }
  async purgeJobRuns(before: Date): Promise<void> {
    await this.db.query('DELETE FROM job_runs WHERE started_at < $1', [before.toISOString()]);
  }

  async usePasswordResets(userId: string, now: Date): Promise<void> {
    await this.db.query('UPDATE password_resets SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL', [userId, now.toISOString()]);
  }

  async expireCopyLinks(studioId: string, consentId: string, now: Date): Promise<void> {
    await this.db.query('UPDATE copy_links SET expires_at = $3 WHERE studio_id = $1 AND consent_id = $2 AND expires_at > $3', [studioId, consentId, now.toISOString()]);
  }

  async ping(): Promise<void> {
    await this.db.query('SELECT 1');
  }
  async reset(): Promise<void> {
    await this.db.exec('TRUNCATE studios, job_runs CASCADE');
  }
}
