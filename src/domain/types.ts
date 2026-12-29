// Tipos del dominio.
import type { Lang, ProductColumn } from '../profile/types.js';

/** Clave de un servicio del perfil del negocio («tatuaje», «laser»…). */
export type ServiceKey = string;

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
  /** El mismo texto en otros idiomas del formulario. Sin traducción, el correo va entero en castellano. */
  translations?: Partial<Record<Lang, { subject: string; body: string }>>;
}

export interface Studio {
  id: string;
  slug: string;
  /** Nombre comercial. */
  name: string;
  /** Titular: nombre o razón social del responsable. Vacío: el nombre comercial. */
  legalName: string;
  cif: string;
  /** Número de la autorización municipal o sanitaria. Sale en el justificante (Decret 90/2008, art. 5.3). */
  authorization: string;
  color: string;
  services: ServiceKey[];
  artists: string[];
  /** Qué servicios hace cada profesional. Quien no aparece los hace todos: se pregunta con `artistsFor`. */
  artistServices: Record<string, ServiceKey[]>;
  city: string;
  address: string;
  phone: string;
  /** Correo de contacto, también para ejercer los derechos de protección de datos. */
  email: string;
  logo: string | null;
  birthday: BirthdayConfig;
  createdAt: string;
  /** AF-32: pendiente (sin contrato de encargado), activo o de baja. Solo el activo recibe consentimientos. */
  status: StudioStatus;
  /** Aceptación del contrato de encargado del tratamiento (AF-24): versión, cuándo y quién. */
  dpa: DpaAcceptance | null;
  /** Versión de los textos que ha aprobado el estudio (AF-23). null: no consta. */
  textsApproved: string | null;
  /** Cuándo se dio de baja. */
  closedAt: string | null;
  /** No atiende a menores de 18 años en ningún servicio. */
  adultsOnly: boolean;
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
  /** Contraseña provisional, que ha dado ANAX: hasta cuándo vale. Al entrar hay que cambiarla. null: es la suya. */
  passwordUntil: string | null;
  active: boolean;
  createdAt: string;
}

/** Persona de ANAX: da de alta estudios y sus accesos (AF-45). No pertenece a ninguno ni ve los datos de sus clientes. */
export type AnaxUser = Omit<StudioUser, 'studioId' | 'role'>;

export type AnaxAction = 'alta' | 'acceso' | 'contrato';

export interface AnaxRecord {
  action: AnaxAction;
  userName: string;
  at: string;
}

/** Quién hace algo. userId null: el propio cliente o un proceso automático. */
export interface Actor {
  userId: string | null;
  name: string;
  ip: string | null;
}

/** Acciones que quedan en el registro de accesos (AF-22). Lo que cambia un consentimiento va además en sus hechos. */
export const ACCESS_ACTIONS = [
  'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'editar_anexo', 'verificar_integridad',
  'ver_cliente', 'enviar_correo', 'ver_correo', 'descarga_cliente', 'cambiar_contrasena', 'restablecer_contrasena', 'baja_comercial',
  'comprobar', 'registrar_sesion', 'cambiar_estado', 'descargar_expediente', 'ver_registro', 'descargar_registro',
  'corregir_cliente', 'exportar_cliente', 'bloquear_cliente', 'suprimir_cliente',
] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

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

export type DocumentType = 'dni' | 'nie' | 'otro';

export interface Client {
  id: string;
  studioId: string;
  firstName: string;
  lastName: string;
  /** Documento de identidad: DNI, NIE, pasaporte u otro. */
  dni: string;
  birthDate: string;
  email: string;
  phone: string;
  address: string;
  /** Idioma en el que firmó por última vez: el de sus correos. */
  lang: Lang;
  marketing: boolean;
  marketingAt: string | null;
  /** De dónde salió el último cambio del permiso de promociones (AF-14). */
  marketingSource: MarketingSource | null;
  /** Cuándo comprobó el equipo su documento (AF-40). null: los datos son los que escribió, sin comprobar. */
  verifiedAt: string | null;
  /** Cuándo pidió que se borraran sus datos, si la ley obliga a conservar algo. Ver blocking.ts: si vuelve, la ficha se abre. */
  blockedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Consentimientos ─────────────────────────────────────────────────────────

/**
 * Estado de un consentimiento:
 * pendiente (firmado, sin comprobar) → listo (comprobado: se puede empezar) → en_curso (faltan sesiones) → terminado.
 * aplazado: el equipo decidió no empezar. revocado: la persona se echó atrás. anulado: se firmó por error.
 */
/** Los dos montones de la pantalla «Hoy»: a quién hay que comprobar y con quién falta alguna sesión. */
export const STATUS_GROUPS = { esperando: ['pendiente', 'aplazado'], trabajo: ['listo', 'en_curso'] } as const;
export type StatusGroup = keyof typeof STATUS_GROUPS;

export const CONSENT_STATUSES = ['pendiente', 'aplazado', 'listo', 'en_curso', 'terminado', 'revocado', 'anulado'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

/** Datos de un consentimiento para listados y rutas. Lo firmado, completo, está en su copia cifrada (SignedRecord). */
export interface Consent {
  id: string;
  studioId: string;
  clientId: string;
  /** Momento de la firma. */
  signedAt: string;
  /** 1: firmado antes de la versión 1.0 (su huella no se puede recalcular). 2: copia íntegra guardada. */
  schema: 1 | 2;
  status: ConsentStatus;
  service: ServiceKey;
  zone: string;
  artist: string;
  lang: Lang;
  /** Nombre y documento tal como se firmaron. */
  signerName: string;
  signerDocument: string;
  ageAtSigning: number;
  /** Firma con representante: menor de edad o persona con apoyos. */
  represented: 'menor' | 'apoyo' | null;
  permissions: { marketing: boolean; images: boolean };
  textsVersion: string;
  /** SHA-256 de la copia firmada. Nunca se recalcula. */
  signHash: string;
}

/** Hechos de un consentimiento después de la firma (AF-35): solo se añaden y van encadenados. */
export const EVENT_KINDS = [
  'firmado', 'comprobado', 'aplazado', 'sesion', 'sellado', 'copia_enviada', 'copia_descargada',
  'revocado', 'anulado', 'imagenes_retiradas', 'reaccion', 'nota',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface ConsentEvent {
  seq: number;
  kind: EventKind;
  at: string;
  userId: string | null;
  userName: string;
  /** Detalle, con claves en castellano: también sale en el expediente. */
  data: Record<string, unknown>;
}

export type DocumentKind = 'firmado' | 'sellado' | 'justificante';

/** PDF guardado. Una vez guardado no cambia. */
export interface DocumentInfo {
  name: string;
  consentId: string;
  kind: DocumentKind;
  /** Justificantes: sesión y versión (una corrección crea otra versión). */
  session: number | null;
  version: number | null;
  /** null en los PDF antiguos cuya huella no se guardó. */
  sha256: string | null;
  createdAt: string;
}

/** Producto utilizado: tinta, joya… Las columnas las decide el perfil. */
export type Product = Record<ProductColumn, string>;

/** Sesión realizada (AF-41). Corregirla crea otra versión: las anteriores se conservan. */
export interface WorkSession {
  consentId: string;
  session: number;
  version: number;
  date: string;
  applicator: string;
  products: Product[];
  fields: Array<{ clave: string; pregunta: string; respuesta: string }>;
  notes: string;
  /** Justificante entregado. null en las sesiones de la versión anterior. */
  document: string | null;
  createdAt: string;
  createdBy: string;
}

/** Sello de tiempo de un consentimiento (AF-36). */
export interface StampState {
  consentId: string;
  status: 'pendiente' | 'sellado' | 'error';
  attempts: number;
  stampedAt: string | null;
  authority: string | null;
  lastError: string | null;
}

export type MailStatus = 'simulado' | 'enviado' | 'error';
export type MailKind = 'cumpleaños' | 'copia' | 'justificante' | 'recuperacion' | 'invitacion' | 'prueba';

export interface Mail {
  id: string;
  studioId: string;
  /** null en correos que no van a un cliente (recuperación, invitación). */
  clientId: string | null;
  /** Consentimiento al que va ligado (copia y justificante). */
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

/** Enlace de un solo consentimiento para que el cliente vea sus documentos (AF-16). */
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
