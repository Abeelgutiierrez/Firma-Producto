// Configuración leída de variables de entorno. Ningún valor secreto tiene un valor por defecto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RetentionPolicy } from './storage/retention.js';
import { parseRetention } from './storage/retention.js';

export interface Config {
  port: number;
  host: string;
  /** Dirección pública que se codifica en el QR. Vacía: la IP de la red local. */
  publicUrl: string;
  dataDir: string;
  publicDir: string;
  /** Modo demo: carga los datos ficticios si no hay datos y muestra las pistas de la demo. */
  demo: boolean;
  /** Postgres. Vacía: PGlite en DATA_DIR/pglite (solo desarrollo y demo; en producción es obligatoria). */
  databaseUrl: string;
  /** Claves de cifrado (AF-9). Obligatoria en producción. Ver docs/claves.md. */
  dataKeys: string;
  production: boolean;
  /** Detrás de un proxy (Easypanel): la IP del cliente sale de X-Forwarded-For. Por defecto, en producción. */
  trustProxy: boolean;
  /** Clave de la API de Brevo (secreto de Easypanel). Vacía: correos simulados. */
  brevoApiKey: string;
  /** Remitente verificado en Brevo (dominio propio, AF-13), p. ej. avisos@dominio. */
  mailFrom: string;
  mailFromName: string;
  /** Avisos al equipo (AF-31): correo y/o webhook. Vacíos: los avisos solo quedan en el registro. */
  alertEmail: string;
  alertWebhookUrl: string;
  /** Nombre del entorno en los avisos (producción, pruebas…). */
  environment: string;
  /** Plazos de conservación (AF-25), de RETENTION. Sin definir: solo se limpia lo técnico caducado. */
  retention: RetentionPolicy;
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

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cwd = process.cwd();
  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0',
    publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
    dataDir: path.resolve(cwd, env.DATA_DIR || 'data'),
    publicDir: path.resolve(cwd, env.PUBLIC_DIR || 'public'),
    demo: env.DEMO_DATA === 'true',
    databaseUrl: env.DATABASE_URL || '',
    dataKeys: env.DATA_KEYS || '',
    production: env.NODE_ENV === 'production',
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : env.NODE_ENV === 'production',
    brevoApiKey: env.BREVO_API_KEY || '',
    mailFrom: env.MAIL_FROM || '',
    mailFromName: env.MAIL_FROM_NAME || 'ANAX Firma',
    alertEmail: env.ALERT_EMAIL || '',
    alertWebhookUrl: env.ALERT_WEBHOOK_URL || '',
    retention: parseRetention(env.RETENTION),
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
