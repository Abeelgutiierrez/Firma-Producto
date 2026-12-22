// Interfaz del almacenamiento de datos. El resto de la app solo habla con esto,
// así AF-8 puede cambiar la implementación por Postgres sin tocar rutas ni lógica.
//
// Reglas para cualquier implementación:
// - Todo devuelve copias: cambiar un objeto devuelto no cambia nada hasta llamar a save*().
// - Todo lo que pertenece a un estudio se consulta con su studioId (aislamiento entre estudios).
// - Las listas van ordenadas de más reciente a más antiguo (createdAt descendente).
import type { AccessEntry, AccessRecord, Client, Consent, CopyLink, JobRun, Mail, PasswordReset, Studio, StudioUser } from '../domain/types.js';

export interface Store {
  listStudios(): Promise<Studio[]>;
  studioBySlug(slug: string): Promise<Studio | null>;
  studioById(id: string): Promise<Studio | null>;
  /** Borra el estudio con todos sus datos (AF-32). Solo tras la baja y la devolución de los datos. */
  deleteStudio(id: string): Promise<void>;
  saveStudio(studio: Studio): Promise<void>;

  /** Sin studioId: el acceso se hace por correo, que es único en todo el sistema. */
  userByEmail(email: string): Promise<StudioUser | null>;
  userById(studioId: string, id: string): Promise<StudioUser | null>;
  usersOf(studioId: string): Promise<StudioUser[]>;
  saveUser(user: StudioUser): Promise<void>;

  clientById(studioId: string, id: string): Promise<Client | null>;
  clientByDni(studioId: string, dni: string): Promise<Client | null>;
  clientsOf(studioId: string): Promise<Client[]>;
  saveClient(client: Client): Promise<void>;

  /** Sin studioId: lo usan los enlaces públicos, que se protegen con publicToken. */
  consentById(id: string): Promise<Consent | null>;
  consentsOf(studioId: string): Promise<Consent[]>;
  consentsOfClient(studioId: string, clientId: string): Promise<Consent[]>;
  saveConsent(consent: Consent): Promise<void>;

  mailById(studioId: string, id: string): Promise<Mail | null>;
  mailsOf(studioId: string): Promise<Mail[]>;
  /** ¿Se envió ya la felicitación automática (no manual) de ese año? */
  birthdayMailSent(clientId: string, year: number): Promise<boolean>;
  saveMail(mail: Mail): Promise<void>;
  /**
   * Reserva la felicitación automática de un cliente y año (AF-15). Devuelve el número de intento, o null si otra
   * instancia ya la tiene, ya se envió o se agotaron los intentos. Solo la primera vez o para reintentar un error
   * cuyo momento ha llegado (o una reserva abandonada antes de staleBefore, p. ej. por un reinicio a medias).
   */
  claimBirthday(c: { studioId: string; clientId: string; year: number }, now: Date, opts: { maxAttempts: number; staleBefore: Date }): Promise<number | null>;
  /** Cierra la reserva: enviado, o error con su motivo y cuándo reintentar (null: no se reintenta más). */
  finishBirthday(clientId: string, year: number, r: { status: 'enviado' | 'error'; mailId: string | null; error?: string; nextAttemptAt?: Date | null }, now: Date): Promise<void>;

  /** Estado de las tareas programadas (AF-15). No es de ningún estudio. */
  startJobRun(job: string, now: Date): Promise<number>;
  finishJobRun(id: number, r: { status: JobRun['status']; sent: number; errors: number; error?: string | null }, now: Date): Promise<void>;
  lastJobRun(job: string): Promise<JobRun | null>;
  purgeJobRuns(before: Date): Promise<void>;

  /** Correos ligados a un consentimiento (copias al cliente), del más reciente al más antiguo. */
  mailsOfConsent(studioId: string, consentId: string): Promise<Mail[]>;

  /** Enlaces de copia (AF-16). Sin studioId al buscar: el token es la protección. */
  saveCopyLink(link: CopyLink): Promise<void>;
  copyLinkByHash(tokenHash: string): Promise<CopyLink | null>;
  /** Hace caducar ya los enlaces vigentes de un consentimiento (al reenviar). */
  expireCopyLinks(studioId: string, consentId: string, now: Date): Promise<void>;

  /** Recuperación de contraseña (AF-19). Sin studioId al buscar: el token es la protección. */
  savePasswordReset(reset: PasswordReset): Promise<void>;
  passwordResetByHash(tokenHash: string): Promise<PasswordReset | null>;
  /** Marca como usados todos los enlaces pendientes de una persona. */
  usePasswordResets(userId: string, now: Date): Promise<void>;

  /** Registro de accesos (AF-22): solo añadir. */
  logAccess(entry: AccessEntry): Promise<void>;
  /** Historial de accesos a un consentimiento, cliente o correo de un estudio, del más reciente al más antiguo. */
  accessLogFor(studioId: string, target: string, limit?: number): Promise<AccessRecord[]>;

  /** Comprueba que la base responde (/health). */
  ping(): Promise<void>;

  /** Borra todos los datos. Solo para el script de demo y las pruebas. */
  reset(): Promise<void>;
}

/** Estudio y consentimiento a los que pertenece un PDF. */
export interface PdfOwner {
  studioId: string;
  consentId: string;
}

/** Almacenamiento de los PDF firmados (cifrados, AF-10). */
export interface PdfStorage {
  put(name: string, bytes: Uint8Array, owner: PdfOwner): Promise<void>;
  get(name: string): Promise<Buffer | null>;
  clear(): Promise<void>;
}
