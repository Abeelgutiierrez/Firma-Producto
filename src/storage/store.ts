// Interfaz del almacenamiento. El resto de la app solo habla con esto.
//
// Reglas para cualquier implementación:
// - Todo devuelve copias: cambiar un objeto devuelto no cambia nada hasta llamar a save*().
// - Todo lo que pertenece a un estudio se consulta con su studioId (aislamiento entre estudios).
// - Las listas van ordenadas de más reciente a más antiguo, salvo que se diga otra cosa.
// - Un consentimiento, su copia, su PDF y sus hechos se guardan a la vez o no se guardan, y después no cambian.
import type { SignedRecord } from '../domain/record.js';
import type {
  AccessEntry, AccessRecord, AnaxAction, AnaxRecord, AnaxUser, Actor, Client, Consent, ConsentEvent, ConsentStatus, CopyLink, DocumentInfo, DocumentKind, EventKind,
  JobRun, Mail, PasswordReset, Product, StampState, Studio, StudioUser, WorkSession,
} from '../domain/types.js';

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  size: number;
}

export interface NewDocument {
  name: string;
  kind: DocumentKind;
  session: number | null;
  version: number | null;
  bytes: Uint8Array;
  sha256: string;
}

export interface NewEvent {
  kind: EventKind;
  at: string;
  /** null: la propia persona o un proceso automático. */
  actor: Pick<Actor, 'userId' | 'name'> | null;
  data: Record<string, unknown>;
}

export interface SignedInput {
  consent: Omit<Consent, 'clientId'>;
  recordText: string;
  /** Ficha que se crea si el estudio no tiene ninguna con ese documento. La que ya exista no se toca. */
  client: Client;
  submission: string | null;
  document: NewDocument;
  event: NewEvent;
}

/** Un hecho nuevo y todo lo que cambia con él. */
export interface ConsentChange {
  event: NewEvent;
  /** Estados desde los que se puede hacer. Si alguien lo ha cambiado entretanto: ConflictError. */
  from?: readonly ConsentStatus[];
  status?: ConsentStatus;
  session?: Omit<WorkSession, 'consentId' | 'session' | 'version'> & { session: number; version: number };
  documents?: NewDocument[];
  /** Ficha del cliente con los datos comprobados. */
  client?: Client;
  stamp?: { stampedAt: string; authority: string };
}

/** Otra persona ha cambiado el consentimiento entretanto. */
export class ConflictError extends Error {}

export interface ConsentFilter {
  q?: string;
  /** Claves de servicio cuyo nombre coincide con lo buscado (el nombre está en el perfil, no en la base). */
  services?: Array<{ word: string; keys: string[] }>;
  statuses?: readonly ConsentStatus[];
  page?: number;
  size?: number;
}

export interface ConsentStats {
  today: number;
  week: number;
  month: number;
  total: number;
  byStatus: Record<ConsentStatus, number>;
}

/** Fila del libro de registro: una sesión con su consentimiento. */
export interface RegisterRow extends WorkSession {
  service: string;
  signerName: string;
  signerDocument: string;
  clientId: string;
  status: ConsentStatus;
}

export interface RegisterFilter {
  from?: string;
  to?: string;
  /** Marca, nombre, lote o número de registro de un producto; o nombre o documento de la persona. */
  q?: string;
  /** Con las fichas bloqueadas: solo para una inspección o un juez (LOPDGDD, art. 32). */
  blocked?: boolean;
  page?: number;
  size?: number;
}

/** Cómo usa el programa un estudio: solo recuentos y fechas (el resumen de ANAX). Sin las fichas bloqueadas. */
export interface StudioUsage {
  /** Firmas de los últimos 7 días, de los 7 anteriores, de los últimos 30 y de siempre. */
  week: number;
  previousWeek: number;
  month: number;
  total: number;
  lastSigned: string | null;
  /** Firmas que llevan días sin comprobar. */
  waiting: number;
  /** Sesiones registradas en los últimos 30 días. */
  sessions: number;
  mailsSent: number;
  /** Correos de los últimos 7 días que no salieron y no se han vuelto a mandar. */
  mailsFailed: number;
  /** Personas con acceso al panel. */
  people: number;
  /** Última vez que alguien del estudio entró o consultó algo. */
  lastUse: string | null;
  /** Hasta cuándo vale la contraseña provisional del dueño. null: ya tiene la suya. */
  ownerUntil: string | null;
}

export interface JobHealth {
  job: string;
  lastStatus: JobRun['status'];
  lastOk: string | null;
}

/** Fallo del programa: qué tipo, cuántas veces y cuándo. Sin detalle ni datos de nadie. */
export interface Incident {
  key: string;
  title: string;
  times: number;
  lastAt: string;
}

export interface ServiceHealth {
  lastMail: string | null;
  lastMailError: string | null;
  stamped: number;
  stampsStuck: number;
}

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

  /** Las personas de ANAX (AF-45), aparte de las de los estudios. */
  anaxUserByEmail(email: string): Promise<AnaxUser | null>;
  anaxUserById(id: string): Promise<AnaxUser | null>;
  anaxUsers(): Promise<AnaxUser[]>;
  saveAnaxUser(user: AnaxUser): Promise<void>;
  /** Qué ha hecho ANAX en un estudio. */
  logAnax(entry: { studioId: string; userId: string; action: AnaxAction; ip: string | null }): Promise<void>;
  anaxLogOf(studioId: string): Promise<AnaxRecord[]>;

  /** Recuentos de cada estudio, por su id. El único sitio donde se consultan todos a la vez. */
  usage(now: Date, opts: { waitingDays: number }): Promise<Map<string, StudioUsage>>;
  /** Firmas de todos los estudios por semanas (7 días que acaban hoy), de la más antigua a la actual. */
  signedByWeek(now: Date, weeks: number): Promise<number[]>;
  jobHealth(): Promise<JobHealth[]>;
  serviceHealth(opts: { stampAttempts: number }): Promise<ServiceHealth>;
  /** Anota un fallo del programa. Los de hace más de 90 días se borran. */
  noteIncident(key: string, title: string, now: Date): Promise<void>;
  incidents(since: Date): Promise<Incident[]>;

  clientById(studioId: string, id: string): Promise<Client | null>;
  clientByDocument(studioId: string, document: string): Promise<Client | null>;
  /** Todos los clientes de un estudio, para exportarlo. Para el panel, searchClients. */
  clientsOf(studioId: string): Promise<Client[]>;
  /** Clientes con correo que aceptan promociones, por si hoy es su cumpleaños. */
  marketingClients(studioId: string): Promise<Client[]>;
  /** Por apellidos. Los bloqueados solo salen si se piden. */
  searchClients(studioId: string, f: { q?: string; page?: number; size?: number; blocked?: boolean }): Promise<Page<Client & { consents: number }>>;
  saveClient(client: Client): Promise<void>;
  /** Bloquea la ficha (LOPDGDD, art. 32): sale de las listas, sin promociones, y se borran sus correos. */
  blockClient(studioId: string, id: string, now: Date): Promise<void>;
  /** Borra la ficha con sus consentimientos, documentos y correos. Quien llama comprueba antes los plazos legales. */
  deleteClient(studioId: string, id: string): Promise<void>;

  /** Sin studioId: lo usan los enlaces públicos, protegidos con su propio token. */
  consentById(id: string): Promise<Consent | null>;
  consentsOf(studioId: string): Promise<Consent[]>;
  consentsOfClient(studioId: string, clientId: string): Promise<Consent[]>;
  searchConsents(studioId: string, filter: ConsentFilter): Promise<Page<Consent>>;
  consentStats(studioId: string, now?: Date): Promise<ConsentStats>;
  /** Guarda el consentimiento con su copia, su PDF y su primer hecho. repeated: ese envío ya estaba guardado. */
  saveSigned(input: SignedInput): Promise<{ consent: Consent; repeated: boolean }>;
  /** Lo firmado, tal cual. En los de la versión anterior se reconstruye y `text` es null. */
  signedRecord(consent: Pick<Consent, 'id' | 'schema'>): Promise<{ record: SignedRecord; text: string | null } | null>;
  /** Añade un hecho y sus consecuencias, todo a la vez. */
  addEvent(consent: Pick<Consent, 'id' | 'studioId'>, change: ConsentChange): Promise<ConsentEvent>;
  eventsOf(consentId: string): Promise<ConsentEvent[]>;
  /** ¿Está intacta la cadena de hechos? Devuelve el primer hecho que no cuadra, o null si está bien. */
  brokenEvent(consentId: string): Promise<number | null>;

  /** Sesiones de un consentimiento, de la primera a la última, con todas sus versiones. */
  sessionsOf(consentId: string): Promise<WorkSession[]>;
  /** Libro de registro (AF-41): la última versión de cada sesión. */
  register(studioId: string, filter: RegisterFilter): Promise<Page<RegisterRow>>;
  /** Productos usados últimamente en un servicio, sin repetir: para no volver a escribirlos. */
  recentProducts(studioId: string, service: string, limit?: number): Promise<Product[]>;
  /** Hechos de un tipo en todo el estudio (reacciones adversas del libro de registro), sin las fichas bloqueadas salvo que se pidan. */
  eventsOfKind(studioId: string, kind: EventKind, opts?: { limit?: number; blocked?: boolean }): Promise<Array<ConsentEvent & { consentId: string; signerName: string; service: string }>>;

  /** Sello de tiempo (AF-36). */
  stampOf(consentId: string): Promise<StampState | null>;
  /** Reserva el siguiente consentimiento sin sellar. null: no queda ninguno por ahora. */
  claimStamp(now: Date, opts: { maxAttempts: number; staleBefore: Date }): Promise<{ consent: Consent; attempt: number } | null>;
  failStamp(consentId: string, r: { error: string; nextAttemptAt: Date | null }, now: Date): Promise<void>;
  /** Cuántos consentimientos hay en cada situación. «sin_pedir»: firmados sin autoridad configurada. */
  stampCounts(): Promise<Record<StampState['status'] | 'sin_pedir', number>>;
  /** Vuelve a poner en cola los que han fallado, también los que agotaron los intentos. Devuelve cuántos. */
  retryStamps(now: Date): Promise<number>;

  mailById(studioId: string, id: string): Promise<Mail | null>;
  mailsOf(studioId: string, page?: { page?: number; size?: number }): Promise<Page<Mail>>;
  mailsOfClient(studioId: string, clientId: string): Promise<Mail[]>;
  saveMail(mail: Mail): Promise<void>;
  /** Felicitaciones automáticas enviadas en un año. */
  birthdaysSent(studioId: string, year: number): Promise<number>;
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
  /** Cuándo se borró o se bloqueó por última vez una ficha a petición de la persona. */
  lastErasure(): Promise<string | null>;
  purgeJobRuns(before: Date): Promise<void>;

  /** Correos ligados a un consentimiento (copias y justificantes), del más reciente al más antiguo. */
  mailsOfConsent(studioId: string, consentId: string): Promise<Mail[]>;

  /** Enlaces a los documentos (AF-16). Sin studioId al buscar: el token es la protección. */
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
  /** Todos los accesos de un estudio, del más antiguo al más reciente. Para devolverle sus datos. */
  accessLogOf(studioId: string): Promise<AccessRecord[]>;

  /** Comprueba que la base responde (/health). */
  ping(): Promise<void>;

  /** Borra todos los datos. Solo para el script de demo y las pruebas. */
  reset(): Promise<void>;
}

export interface PdfOwner {
  studioId: string;
  consentId: string;
}

/** Lectura de los PDF. Se guardan con su consentimiento, a través de Store, y no se pueden cambiar. */
export interface PdfStorage {
  /** Documentos de un consentimiento, del primero al último. */
  list(consentId: string): Promise<DocumentInfo[]>;
  get(consentId: string, name: string): Promise<{ info: DocumentInfo; bytes: Buffer } | null>;
}
