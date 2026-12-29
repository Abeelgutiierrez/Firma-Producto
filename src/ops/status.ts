// El resumen de ANAX: qué funciona, qué falla y cómo usa el programa cada negocio.
// Solo recuentos y fechas: aquí no llega ningún dato de los clientes de nadie.
import { draftReason, hasOperator } from '../catalogue/legal.js';
import type { Config } from '../config.js';
import { BIRTHDAY_JOB } from '../domain/email.js';
import { studioGaps } from '../domain/studios.js';
import type { Studio } from '../domain/types.js';
import { fmtDate, fmtDateTime } from '../domain/util.js';
import type { BusinessProfile } from '../profile/types.js';
import { hasRetention, RETENTION_JOB } from '../storage/retention.js';
import type { Incident, JobHealth, ServiceHealth, StudioUsage } from '../storage/store.js';
import { BACKUP_JOB } from './backup.js';

/** bien; revisar: falta algo o conviene mirarlo; falla: no está funcionando. */
export type Level = 'bien' | 'revisar' | 'falla';
export interface Problem { level: Exclude<Level, 'bien'>; text: string }
export interface Piece { name: string; level: Level; text: string }

const HOUR = 3600000;
const DAY = 24 * HOUR;
/** Sin firmas durante estos días, conviene llamar al negocio. */
export const QUIET_DAYS = 14;
/** Días que se enseña un fallo del programa. */
export const INCIDENT_DAYS = 7;
/** Una firma tiene que comprobarse antes de empezar: a partir de estos días, algo se está quedando a medias. */
export const WAITING_DAYS = 3;
/** Intentos de sellar a partir de los que ya no es un fallo pasajero. */
export const STAMP_ATTEMPTS = 4;

const since = (at: string, now: Date): number => now.getTime() - new Date(at).getTime();
const count = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n.toLocaleString('es')} ${many}`);
export const worst = (levels: Level[]): Level => (levels.includes('falla') ? 'falla' : levels.includes('revisar') ? 'revisar' : 'bien');

/** Qué hay que mirar de un negocio, primero lo que falla. `texts`: versión actual de los textos. */
export function studioProblems(s: Studio, u: StudioUsage, texts: string, now: Date): Problem[] {
  if (s.status === 'baja') return [];
  const out: Problem[] = [];
  const add = (level: Problem['level'], text: string): void => { out.push({ level, text }); };
  if (u.mailsFailed) add('falla', `${count(u.mailsFailed, 'correo no ha salido', 'correos no han salido')} en los últimos 7 días. El negocio los ve en «Correos»`);
  if (s.status === 'pendiente') add('revisar', 'Falta registrar el contrato: nadie puede firmar todavía');
  if (u.ownerUntil) {
    add('revisar', new Date(u.ownerUntil) > now
      ? `Todavía no ha entrado. Su contraseña provisional vale hasta el ${fmtDate(u.ownerUntil)}`
      : 'No llegó a entrar y su contraseña provisional ha caducado. Dale otra');
  }
  const gaps = studioGaps(s);
  if (gaps.length) add('revisar', `Falta en sus ajustes: ${gaps.join(', ')}`);
  if (s.status === 'activo') {
    if (s.textsApproved !== texts) add('revisar', s.textsApproved ? 'Los textos han cambiado desde que los aprobó' : 'No consta que haya aprobado los textos');
    const quiet = Math.floor(since(u.lastSigned ?? s.createdAt, now) / DAY);
    if (quiet >= QUIET_DAYS) add('revisar', u.lastSigned ? `Lleva ${quiet} días sin firmas` : 'Todavía no tiene ninguna firma');
    if (u.waiting) add('revisar', `${count(u.waiting, 'firma lleva', 'firmas llevan')} más de ${WAITING_DAYS} días sin comprobar`);
  }
  return out;
}

export interface SystemInput {
  config: Config;
  profile: BusinessProfile;
  mailLive: boolean;
  jobs: JobHealth[];
  service: ServiceHealth;
  incidents: Incident[];
}

/** Las piezas del programa que comparten todos los negocios. */
export function systemPieces({ config, profile, mailLive, jobs, service, incidents }: SystemInput, now: Date): Piece[] {
  const piece = (name: string, level: Level, text: string): Piece => ({ name, level, text });

  /** Una tarea que se repite sola: falla si la última acabó mal o si lleva demasiado sin acabar bien. */
  const job = (name: string, key: string, hours: number, done: string): Piece => {
    const j = jobs.find((x) => x.job === key);
    if (!j) return piece(name, 'revisar', 'Todavía no se ha hecho ninguna vez');
    const last = j.lastOk ? `La última que salió bien es del ${fmtDateTime(j.lastOk)}` : 'Todavía no ha salido bien ninguna';
    if (j.lastStatus === 'fallida') return piece(name, 'falla', `La última ha fallado. ${last}. Se reintenta sola`);
    if (!j.lastOk || since(j.lastOk, now) > hours * HOUR) return piece(name, 'falla', last);
    return piece(name, 'bien', `${done} ${fmtDateTime(j.lastOk)}`);
  };

  const errors = incidents.filter((i) => /^(peticion|proceso):/.test(i.key));
  const times = errors.reduce((n, i) => n + i.times, 0);
  const latest = errors.map((i) => i.lastAt).sort().at(-1);
  const changed = errors.find((i) => i.key === 'peticion:409');
  const server = changed ? piece('Programa', 'falla', `Un documento no coincide con su huella (${fmtDateTime(changed.lastAt)}). No toques nada y avisa a quien lo mantiene`)
    : latest ? piece('Programa', since(latest, now) < DAY ? 'falla' : 'revisar', `${count(times, 'error', 'errores')} en los últimos ${INCIDENT_DAYS} días. El último, el ${fmtDateTime(latest)}. El motivo está en los registros del servidor`)
      : piece('Programa', 'bien', `Sin errores en los últimos ${INCIDENT_DAYS} días`);

  const { lastMail, lastMailError } = service;
  const mail = !mailLive ? piece('Correos', 'revisar', 'Sin conectar: no sale ninguno')
    : lastMailError && since(lastMailError, now) < INCIDENT_DAYS * DAY && (!lastMail || lastMail < lastMailError) ? piece('Correos', 'falla', `El último no ha salido (${fmtDateTime(lastMailError)})`)
      : piece('Correos', 'bien', lastMail ? `El último salió el ${fmtDateTime(lastMail)}` : 'Conectados. Todavía no ha salido ninguno');

  const stamps = !config.tsa.url ? piece('Sello de tiempo', 'revisar', 'Sin conectar: las firmas valen, pero no llevan sello')
    : service.stampsStuck ? piece('Sello de tiempo', 'falla', `${count(service.stampsStuck, 'firma sigue', 'firmas siguen')} sin sello después de varios intentos. Valen igual y se sigue intentando`)
      : piece('Sello de tiempo', 'bien', service.stamped ? `${count(service.stamped, 'firma sellada', 'firmas selladas')}` : 'Conectado. Todavía no hay firmas selladas');

  // Una al día: con 30 horas caben el cambio de hora y un reinicio.
  const done = job('Copias de seguridad', BACKUP_JOB, 30, 'La última es del');
  const backups = !config.backup.keys ? piece('Copias de seguridad', 'revisar', 'No se hacen: falta la clave')
    : done.level === 'bien' && !config.backup.s3 ? piece(done.name, 'revisar', `${done.text}, pero solo están en el servidor`) : done;

  const missing = [
    ...(config.alertEmail || config.alertWebhookUrl ? [] : ['quién recibe los avisos de fallos']),
    ...(config.publicUrl.startsWith('https://') ? [] : ['la dirección pública']),
    ...(hasOperator(config.operator) ? [] : ['los datos fiscales de ANAX']),
    ...(hasRetention(config.retention) ? [] : ['los plazos de borrado']),
    ...(draftReason(profile) ? ['dar por buenos los textos que se firman'] : []),
  ];
  return [
    server, mail, stamps, backups,
    ...(profile.options.marketing ? [job('Felicitaciones', BIRTHDAY_JOB, 2, 'Última revisión, el')] : []),
    job('Limpieza de datos', RETENTION_JOB, 13, 'Última revisión, el'),
    missing.length ? piece('Puesta en marcha', 'revisar', `Falta ${missing.join(', ')}`) : piece('Puesta en marcha', 'bien', 'Completa'),
  ];
}
