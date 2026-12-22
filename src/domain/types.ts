// Tipos del dominio. Son los mismos datos que guardaba el mockup en data/db.json.

export type ServiceKey = 'tatuaje' | 'micropigmentacion' | 'piercing';

export interface Signature {
  w: number;
  h: number;
  strokes: Array<Array<[number, number]>>;
}

export interface BirthdayConfig {
  enabled: boolean;
  discount: number;
  validDays: number;
  subject: string;
  body: string;
}

export interface Studio {
  id: string;
  slug: string;
  name: string;
  color: string;
  services: ServiceKey[];
  artists: string[];
  city: string;
  address: string;
  cif: string;
  phone: string;
  email: string;
  logo: string | null;
  birthday: BirthdayConfig;
  createdAt: string;
  /** AF-32: pendiente (sin contrato de encargado), activo o de baja. Solo el activo recibe consentimientos. */
  status: StudioStatus;
  /** Aceptación del contrato de encargado del tratamiento (AF-24): versión, cuándo y quién. */
  dpa: DpaAcceptance | null;
  /** Cuándo se dio de baja. */
  closedAt: string | null;
}

export type StudioStatus = 'pendiente' | 'activo' | 'baja';

export interface DpaAcceptance {
  version: string;
  acceptedAt: string;
  acceptedBy: string;
}

export type Role = 'dueño' | 'empleado';

/** Persona que entra al panel de un estudio (AF-17). */
export interface StudioUser {
  id: string;
  studioId: string;
  email: string;
  name: string;
  role: Role;
  salt: string;
  passwordHash: string;
  active: boolean;
  createdAt: string;
}

/** Acciones que quedan en el registro de accesos (AF-22). */
export type AccessAction = 'ver_consentimiento' | 'ver_pdf' | 'descargar_pdf' | 'editar_anexo' | 'verificar_integridad'
  | 'ver_cliente' | 'enviar_correo' | 'ver_correo' | 'descarga_cliente' | 'cambiar_contrasena' | 'restablecer_contrasena' | 'baja_comercial';

/** Entrada del registro. Sin datos de salud ni contenido: solo quién, qué, sobre qué id y cuándo. */
export interface AccessEntry {
  studioId: string;
  /** null: el propio cliente con su enlace, o un proceso automático. */
  userId: string | null;
  action: AccessAction;
  /** Id del consentimiento, cliente o correo afectado. */
  target: string;
  ip: string | null;
}

export interface AccessRecord extends AccessEntry {
  at: string;
  /** Nombre de la persona del estudio, si la hay. */
  userName: string | null;
}

/**
 * Origen del último cambio del permiso de promociones: el formulario de consentimiento, el enlace de baja
 * del correo, el botón de baja del programa de correo (List-Unsubscribe) o el panel (p. ej. si responde BAJA).
 */
export type MarketingSource = 'formulario' | 'enlace' | 'cabecera' | 'panel';

export interface Client {
  id: string;
  studioId: string;
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  email: string;
  phone: string;
  address: string;
  marketing: boolean;
  marketingAt: string | null;
  /** De dónde salió el último cambio del permiso de promociones (AF-14). */
  marketingSource: MarketingSource | null;
  createdAt: string;
  updatedAt: string;
}

export type HealthAnswers = Record<string, boolean>;

export interface Checks {
  read: boolean;
  privacy: boolean;
  marketing: boolean;
  images: boolean;
}

export interface MinorData {
  tutorName: string;
  tutorDni: string;
  relation: string;
  maturityCert: boolean;
}

export interface Ink {
  brand: string;
  color: string;
  lot: string;
  expiry: string;
  aemps: string;
}

export interface Annex {
  inks: Ink[];
  needles: string;
  notes: string;
  applicator: string;
  updatedAt: string;
}

export interface Evidence {
  signedAt: string;
  ip: string;
  userAgent: string;
  consentVersion: string;
  /** SHA-256 del JSON canónico de todo lo firmado. Nunca se recalcula. */
  signHash: string;
}

export interface Consent {
  id: string;
  studioId: string;
  clientId: string;
  createdAt: string;
  service: ServiceKey;
  zone: string;
  description: string;
  artist: string;
  ageAtSigning: number;
  health: HealthAnswers;
  healthNotes: string;
  checks: Checks;
  minor: MinorData | null;
  signature: Signature;
  tutorSignature: Signature | null;
  annex: Annex | null;
  /** Token para que la persona descargue su copia sin entrar al panel. */
  publicToken: string;
  evidence: Evidence;
  pdfVersion: number;
  pdfFile: string;
  pdfHash: string;
}

export type MailStatus = 'simulado' | 'enviado' | 'error';
export type MailKind = 'cumpleaños' | 'copia' | 'recuperacion' | 'invitacion';

export interface Mail {
  id: string;
  studioId: string;
  /** null en correos que no van a un cliente (recuperación, invitación). */
  clientId: string | null;
  /** Consentimiento al que va ligado (copia al cliente). */
  consentId?: string | null;
  kind: MailKind;
  manual: boolean;
  to: string;
  subject: string;
  html: string;
  code: string;
  validUntil: string;
  createdAt: string;
  year: number;
  status: MailStatus;
  error?: string;
}

/** Enlace de un solo consentimiento para que el cliente descargue su copia (AF-16). */
export interface CopyLink {
  tokenHash: string;
  studioId: string;
  consentId: string;
  createdAt: string;
  expiresAt: string;
}

/** Ejecución de una tarea programada (AF-15). */
export interface JobRun {
  id: number;
  job: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'en_curso' | 'correcta' | 'con_errores' | 'fallida';
  sent: number;
  errors: number;
  error: string | null;
}

/** Solicitud de recuperación de contraseña (AF-19). Solo el hash del token. */
export interface PasswordReset {
  tokenHash: string;
  studioId: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}
