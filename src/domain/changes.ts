// Lo que puede pasar con un consentimiento después de firmarlo, aparte de comprobarlo y registrar sesiones (AF-35, AF-41).
// Nada cambia lo firmado: cada cosa es un hecho más en su historial, con quién y cuándo.
import { obj } from './consents.js';
import type { Deps, FormErrors } from './consents.js';
import type { Actor, Consent, ConsentEvent, ConsentStatus, EventKind } from './types.js';
import { parseDay, str, todayIso } from './util.js';

interface ChangeDefinition {
  kind: EventKind;
  /** Estados desde los que se puede hacer. */
  from: readonly ConsentStatus[];
  status?: ConsentStatus;
  read: (body: Record<string, unknown>, errors: FormErrors, now: Date) => Record<string, unknown>;
}

const required = (body: Record<string, unknown>, key: string, errors: FormErrors, message: string, max = 1000): string => {
  const v = str(body[key], max);
  if (!v) errors[key] = message;
  return v;
};

export const CHANGES = {
  /** La persona se echa atrás. Puede hacerlo sin dar motivos mientras no se haya terminado. */
  revocar: {
    kind: 'revocado', from: ['pendiente', 'aplazado', 'listo', 'en_curso'], status: 'revocado',
    read: (b) => ({ motivo: str(b.motivo, 1000) || 'No ha querido dar el motivo' }),
  },
  /** Se firmó por error (datos de otra persona, servicio equivocado) y no se ha hecho nada con él. */
  anular: {
    kind: 'anulado', from: ['pendiente', 'aplazado', 'listo'], status: 'anulado',
    read: (b, e) => ({ motivo: required(b, 'motivo', e, 'Escribe por qué se anula') }),
  },
  retirar_imagenes: {
    kind: 'imagenes_retiradas', from: ['pendiente', 'aplazado', 'listo', 'en_curso', 'terminado', 'revocado'],
    read: (b) => ({ retiradas_de: str(b.donde, 500) }),
  },
  /** Reacción adversa (art. 10.5: el establecimiento la comunica al Departament de Salut). */
  reaccion: {
    kind: 'reaccion', from: ['en_curso', 'terminado'],
    read: (b, e, now) => {
      const aparicion = str(b.aparicion, 10);
      const comunicada = str(b.comunicada, 10);
      if (!parseDay(aparicion) || aparicion > todayIso(now)) e.aparicion = 'Escribe cuándo empezó';
      if (comunicada && (!parseDay(comunicada) || comunicada > todayIso(now))) e.comunicada = 'La fecha no es válida';
      return {
        aparicion, sintomas: required(b, 'sintomas', e, 'Describe qué le pasa'), producto: str(b.producto, 300),
        atencion_medica: b.atencion === 'si', comunicada_a_salut: comunicada || null,
      };
    },
  },
  nota: {
    kind: 'nota', from: ['pendiente', 'aplazado', 'listo', 'en_curso', 'terminado', 'revocado', 'anulado'],
    read: (b, e) => ({ texto: required(b, 'texto', e, 'Escribe la nota') }),
  },
} satisfies Record<string, ChangeDefinition>;

export type ChangeName = keyof typeof CHANGES;
export const isChange = (v: string): v is ChangeName => Object.hasOwn(CHANGES, v);

/** ¿Se puede hacer ahora? */
export function canChange(name: ChangeName, consent: Consent, events: ConsentEvent[]): boolean {
  if (name === 'retirar_imagenes' && (!consent.permissions.images || events.some((e) => e.kind === 'imagenes_retiradas'))) return false;
  return (CHANGES[name].from as readonly ConsentStatus[]).includes(consent.status);
}

export async function applyChange(deps: Deps, consent: Consent, name: ChangeName, rawBody: unknown, actor: Actor, now = new Date()): Promise<{ errors: FormErrors } | { event: ConsentEvent }> {
  const def: ChangeDefinition = CHANGES[name];
  const errors: FormErrors = {};
  const data = def.read(obj(rawBody), errors, now);
  if (Object.keys(errors).length) return { errors };
  const event = await deps.store.addEvent(consent, {
    from: def.from, ...(def.status ? { status: def.status } : {}), event: { kind: def.kind, at: now.toISOString(), actor, data },
  });
  // Lo firmado por error puede llevar datos de otra persona: los enlaces ya enviados dejan de valer.
  if (name === 'anular') await deps.store.expireCopyLinks(consent.studioId, consent.id, now);
  return { event };
}
