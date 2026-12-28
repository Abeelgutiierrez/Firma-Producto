// Pone el sello de tiempo a los consentimientos en segundo plano (AF-36): firmar nunca espera a la autoridad.
// Si falla, reintenta cada vez más espaciado; si lleva varios intentos, avisa al equipo.
import type { Alerter } from '../ops/alerts.js';
import type { Logger } from '../ops/log.js';
import { errorInfo, scrub } from '../ops/log.js';
import { openDocument } from '../domain/consents.js';
import { sha256 } from '../domain/util.js';
import type { PdfStorage, Store } from '../storage/store.js';
import { stampPdf, verifyStampedPdf } from './pdf-stamp.js';
import type { TimestampAuthority } from './rfc3161.js';

export const STAMP_MAX_ATTEMPTS = 60;
/** Una reserva sin cerrar tras este tiempo es de una instancia que se cayó a medias. */
const STALE_MINUTES = 10;
/** A partir de este intento se avisa: ya no es un fallo pasajero. */
const ALERT_FROM = 4;

/** 5 min, 20 min, 80 min… y como mucho un día. */
export const retryAfterMs = (attempt: number): number => Math.min(5 * 4 ** (attempt - 1), 1440) * 60000;

export interface StampDeps {
  store: Store;
  pdfs: PdfStorage;
  tsa: TimestampAuthority;
  /** Espera entre peticiones: algunas autoridades gratuitas la piden. */
  minIntervalMs?: number;
  alerts?: Alerter;
  log?: Logger;
}

/** Sella el siguiente consentimiento pendiente. false: no queda ninguno por ahora. */
export async function stampNext(deps: StampDeps, now = new Date()): Promise<boolean> {
  const { store } = deps;
  const next = await store.claimStamp(now, { maxAttempts: STAMP_MAX_ATTEMPTS, staleBefore: new Date(now.getTime() - STALE_MINUTES * 60000) });
  if (!next) return false;
  const { consent, attempt } = next;
  try {
    const original = await openDocument(deps, consent.id, `${consent.id}.pdf`);
    if (!original) throw new Error('No está el PDF firmado');
    const file = await stampPdf(original, deps.tsa);
    const check = verifyStampedPdf(file, original);
    if (!check.ok) throw new Error(check.reason);
    const name = `${consent.id}-sellado.pdf`;
    const hash = sha256(file);
    await store.addEvent(consent, {
      documents: [{ name, kind: 'sellado', session: null, version: null, bytes: file, sha256: hash }],
      stamp: { stampedAt: check.time, authority: check.authority },
      event: { kind: 'sellado', at: now.toISOString(), actor: null, data: { documento: name, huella_documento: hash, momento: check.time, autoridad: check.authority } },
    });
  } catch (err) {
    const message = scrub(err instanceof Error ? err.message : String(err));
    const retry = attempt < STAMP_MAX_ATTEMPTS ? new Date(now.getTime() + retryAfterMs(attempt)) : null;
    await store.failStamp(consent.id, { error: message, nextAttemptAt: retry }, now);
    deps.log?.({ level: 'warn', event: 'sello_fallido', consent: consent.id, attempt, ...errorInfo(err) });
    if (attempt >= ALERT_FROM) {
      await deps.alerts?.alert('sello', 'No se pueden sellar los consentimientos',
        `El consentimiento ${consent.id} lleva ${attempt} intentos sin conseguir el sello de tiempo.\nMotivo: ${message}\nLa firma sigue siendo válida y se seguirá intentando. Revisa TSA_URL y el servicio de la autoridad de sellado.`).catch(() => {});
    }
  }
  return true;
}

/** Cola de sellado: kick() la pone en marcha y vuelve enseguida. Nunca hay dos a la vez en la misma instancia. */
export class StampWorker {
  private running: Promise<void> | null = null;
  private stopped = false;

  constructor(private readonly deps: StampDeps) {}

  kick(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.running ??= this.drain().catch((err: unknown) => {
      this.deps.log?.({ level: 'error', event: 'cola_sellos', ...errorInfo(err) });
    }).finally(() => { this.running = null; });
    return this.running;
  }

  private async drain(): Promise<void> {
    while (!this.stopped && await stampNext(this.deps)) {
      if (this.deps.minIntervalMs) await new Promise((r) => { setTimeout(r, this.deps.minIntervalMs).unref(); });
    }
  }

  stop(): void {
    this.stopped = true;
  }
}
