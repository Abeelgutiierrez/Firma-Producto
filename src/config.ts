// Configuración leída de variables de entorno. Ningún valor secreto tiene un valor por defecto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Operator } from './catalogue/legal.js';
import type { SmtpConfig } from './domain/mailer.js';
import type { S3Config } from './ops/s3.js';
import type { RetentionPolicy } from './storage/retention.js';
import { parseRetention } from './storage/retention.js';

export interface Config {
  port: number;
  host: string;
  /** Dirección pública que se codifica en el QR. Vacía: la IP de la red local. */
  publicUrl: string;
  dataDir: string;
  publicDir: string;
  /** Ficheros de la marca del negocio (logo, tipografías, imágenes). */
  brandDir: string;
  /** Modo demo: carga los datos ficticios si no hay datos y muestra las pistas de la demo. */
  demo: boolean;
  /** Postgres. Vacía: PGlite en DATA_DIR/pglite (solo desarrollo y demo; en producción es obligatoria). */
  databaseUrl: string;
  /** Claves de cifrado (AF-9). Obligatoria en producción. Ver docs/claves.md. */
  dataKeys: string;
  production: boolean;
  /** Detrás de un proxy (Easypanel): la IP del cliente sale de X-Forwarded-For. Por defecto, en producción. */
  trustProxy: boolean;
  /** Buzón por el que salen los correos (AF-12). Sin host: Brevo o, si tampoco, correos simulados. */
  smtp: SmtpConfig;
  /** Clave de la API de Brevo (secreto de Easypanel). */
  brevoApiKey: string;
  /** Remitente, p. ej. avisos@dominio (AF-13). Por defecto, el usuario de SMTP. */
  mailFrom: string;
  mailFromName: string;
  /** Avisos al equipo (AF-31): correo y/o webhook. Vacíos: los avisos solo quedan en el registro. */
  alertEmail: string;
  alertWebhookUrl: string;
  /** Nombre del entorno en los avisos (producción, pruebas…). */
  environment: string;
  /** Autoridad de sellado de tiempo (AF-36). Sin dirección: los consentimientos no llevan sello. Ver docs/sello-de-tiempo.md. */
  tsa: { url: string; user: string; password: string; trust: string[]; intervalSeconds: number };
  /** Plazos de conservación (AF-25), de RETENTION. Sin definir: solo se limpia lo técnico caducado. */
  retention: RetentionPolicy;
  /** Empresa que presta el programa: sale en los avisos de privacidad y legales (AF-26). */
  operator: Operator;
  /** Copias de seguridad (AF-30). Sin claves no se hacen. Con s3 salen además del servidor. Ver docs/copias.md. */
  backup: { keys: string; dir: string; days: number; s3: S3Config | null };
}

/** Carga un fichero .env sencillo sin pisar variables ya definidas. */
export function loadEnvFile(file: string): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i.exec(line);
    if (!m?.[1] || m[2] === undefined) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

/** Huellas SHA-256 separadas por comas, con o sin «:». Lanza un error si alguna no lo es, para no arrancar sin control. */
function parseFingerprints(text: string | undefined): string[] {
  return (text ?? '').split(',').map((f) => f.trim().replaceAll(':', '').toLowerCase()).filter(Boolean).map((f) => {
    if (!/^[0-9a-f]{64}$/.test(f)) throw new Error('TSA_TRUST: cada huella SHA-256 tiene 64 cifras hexadecimales.');
    return f;
  });
}

/** Almacén externo de las copias: o están todas las variables o ninguna. */
function readS3(env: NodeJS.ProcessEnv): S3Config | null {
  const names = { endpoint: 'BACKUP_S3_ENDPOINT', region: 'BACKUP_S3_REGION', bucket: 'BACKUP_S3_BUCKET', accessKey: 'BACKUP_S3_ACCESS_KEY', secretKey: 'BACKUP_S3_SECRET_KEY' };
  const missing = Object.values(names).filter((n) => !env[n]);
  if (missing.length === Object.keys(names).length) return null;
  if (missing.length) throw new Error(`Para sacar las copias del servidor faltan ${missing.join(', ')}.`);
  return Object.fromEntries(Object.entries(names).map(([k, n]) => [k, env[n]])) as unknown as S3Config;
}

/** Buzón de salida. Con usuario hace falta su contraseña, y al revés. */
function readSmtp(env: NodeJS.ProcessEnv): SmtpConfig {
  const { SMTP_HOST: host = '', SMTP_USER: user = '', SMTP_PASSWORD: password = '' } = env;
  if (host && Boolean(user) !== Boolean(password)) throw new Error(`Para enviar correos por ${host} falta ${user ? 'SMTP_PASSWORD' : 'SMTP_USER'}.`);
  return { host, port: Number(env.SMTP_PORT) || 587, user, password };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cwd = process.cwd();
  const dataDir = path.resolve(cwd, env.DATA_DIR || 'data');
  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0',
    publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
    dataDir,
    publicDir: path.resolve(cwd, env.PUBLIC_DIR || 'public'),
    brandDir: path.resolve(cwd, env.BRAND_DIR || 'negocio/marca'),
    demo: env.DEMO_DATA === 'true',
    databaseUrl: env.DATABASE_URL || '',
    dataKeys: env.DATA_KEYS || '',
    production: env.NODE_ENV === 'production',
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : env.NODE_ENV === 'production',
    smtp: readSmtp(env),
    brevoApiKey: env.BREVO_API_KEY || '',
    mailFrom: env.MAIL_FROM || (env.SMTP_HOST && env.SMTP_USER?.includes('@') ? env.SMTP_USER : ''),
    mailFromName: env.MAIL_FROM_NAME || 'ANAX Firma',
    alertEmail: env.ALERT_EMAIL || '',
    alertWebhookUrl: env.ALERT_WEBHOOK_URL || '',
    tsa: {
      url: env.TSA_URL || '', user: env.TSA_USER || '', password: env.TSA_PASSWORD || '',
      trust: parseFingerprints(env.TSA_TRUST), intervalSeconds: Math.max(0, Number(env.TSA_INTERVAL ?? 15) || 0),
    },
    retention: parseRetention(env.RETENTION),
    operator: { name: env.OPERATOR_NAME || '', nif: env.OPERATOR_NIF || '', address: env.OPERATOR_ADDRESS || '', email: env.OPERATOR_EMAIL || '' },
    backup: { keys: env.BACKUP_KEYS || '', dir: env.BACKUP_DIR ? path.resolve(cwd, env.BACKUP_DIR) : path.join(dataDir, 'copias'), days: Math.max(1, Number(env.BACKUP_DAYS) || 30), s3: readS3(env) },
    environment: env.APP_ENV || (env.NODE_ENV === 'production' ? 'producción' : 'desarrollo'),
  };
}

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

export function baseUrl(config: Config): string {
  if (config.publicUrl) return config.publicUrl;
  const ip = lanAddresses()[0] ?? 'localhost';
  return `http://${ip}:${config.port}`;
}
