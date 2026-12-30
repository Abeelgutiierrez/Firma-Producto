// Lo que comparten las rutas públicas y las del panel: dependencias ya resueltas, petición y tabla de rutas.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { baseUrl } from '../config.js';
import type { Config } from '../config.js';
import type { KeyRing } from '../crypto/keys.js';
import type { CommercialDeps, Mailer } from '../domain/email.js';
import { parseCookies, send } from '../http/http.js';
import type { RateLimiter, Verdict } from '../http/rate-limit.js';
import type { DbSessions } from '../http/sessions.js';
import { pickLang } from '../i18n/index.js';
import { noAlerts } from '../ops/alerts.js';
import type { Alerter } from '../ops/alerts.js';
import { jsonLogger } from '../ops/log.js';
import type { Logger } from '../ops/log.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import type { PdfStorage, Store } from '../storage/store.js';

export interface AppDeps {
  config: Config;
  profile: BusinessProfile;
  store: Store;
  pdfs: PdfStorage;
  /** Claves (DATA_KEYS): aquí solo firman los enlaces de baja (AF-14) y el pase para abrir los documentos (AF-16). */
  keys: KeyRing;
  mailer: Mailer;
  sessions: DbSessions;
  limiter: RateLimiter;
  /** Registro JSON sin datos personales (AF-31). Por defecto, a la salida estándar. */
  log?: Logger;
  /** Avisos al equipo (AF-31): errores 500 y fallos de envío. */
  alerts?: Alerter;
  /** Cola de sellos de tiempo (AF-36): se la despierta al firmar. Sin ella, los consentimientos no llevan sello. */
  stamps?: { kick: () => void };
  /** Correos de las cuentas de la demo, para la pista de la pantalla de acceso (solo con DEMO_DATA). */
  demoEmails?: string[];
  /** Recibe las tareas que no hacen esperar al cliente (envíos de correo). Las pruebas las esperan. */
  background?: (task: Promise<unknown>) => void;
}

/** Dependencias con sus valores por defecto. También son las de las operaciones con consentimientos (Deps). */
export interface Kit extends Required<Omit<AppDeps, 'stamps'>> {
  stamps: { kick: () => void } | null;
  brandDir: string;
  /** Lo que necesita cualquier correo. */
  mail: CommercialDeps;
}

export function makeKit(deps: AppDeps): Kit {
  const log = deps.log ?? jsonLogger();
  const alerts = deps.alerts ?? noAlerts;
  return {
    ...deps, log, alerts, stamps: deps.stamps ?? null, brandDir: deps.config.brandDir,
    demoEmails: deps.config.demo ? (deps.demoEmails ?? []) : [],
    background: deps.background ?? ((task) => { void task; }),
    mail: { store: deps.store, mailer: deps.mailer, profile: deps.profile, baseUrl: baseUrl(deps.config), keys: deps.keys, alerts },
  };
}

/** Si a la gente le llegan los correos. En la demo se hace como que sí: es para enseñarlo. */
export const sendsMail = (kit: Kit): boolean => kit.mailer.live || kit.config.demo;

/** Una petición. `params`: lo que capturan los paréntesis de la ruta. */
export interface Call {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  path: string;
  params: string[];
  ip: string;
}

export type Method = 'GET' | 'POST';

export const TOO_MANY = 'Demasiados intentos. Espera unos minutos y vuelve a probar.';

/** 429 con la espera recomendada. */
export function tooMany(res: ServerResponse, v: Verdict, body: string, type?: string): void {
  res.setHeader('Retry-After', String(v.retryAfter));
  send(res, 429, body, type);
}

const LANG_COOKIE = 'lang';

/**
 * Idioma de una página pública: el que se elige (y se recuerda en una cookie de sesión), el de la visita anterior o
 * el del navegador. En la tableta del mostrador no se recuerda nada: cada persona empieza en el idioma de la tableta.
 */
export function callLang(kit: Kit, { req, res, url }: Pick<Call, 'req' | 'res' | 'url'>, shared = false): Lang {
  const { languages } = kit.profile;
  const asked = languages.find((l) => l === url.searchParams.get('lang'));
  if (asked && !shared && languages.length > 1) {
    res.setHeader('Set-Cookie', `${LANG_COOKIE}=${asked}; Path=/; HttpOnly; SameSite=Lax${kit.config.production ? '; Secure' : ''}`);
  }
  return pickLang(languages, [asked, shared ? null : parseCookies(req)[LANG_COOKIE]], req.headers['accept-language']);
}
