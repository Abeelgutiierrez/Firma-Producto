// Comprobación antes de empezar (AF-39). La hace una persona del estudio, con el cliente y su documento delante:
// es lo que da fuerza a la firma (quién firmó) y lo que piden el Decret 90/2008 (identidad y salud) y, en el láser,
// el Reglamento (UE) 2022/2346. Solo entonces los datos firmados pasan a la ficha y se activan las promociones.
import type { BusinessProfile } from '../profile/types.js';
import { isBlocked } from './blocking.js';
import type { FormErrors, Deps } from './consents.js';
import { obj } from './consents.js';
import { healthYes, personName } from './record.js';
import type { SignedRecord } from './record.js';
import { serviceOf } from './texts.js';
import type { Actor, Client, Consent, ConsentEvent } from './types.js';
import { fmtDate, str } from './util.js';

export interface ReviewItem {
  /** Nombre de la casilla en el formulario del panel. */
  key: string;
  label: string;
}

export interface ReviewPlan {
  /** Casillas que hay que marcar para poder empezar. */
  items: ReviewItem[];
  /** Respuestas «Sí» del cuestionario, con el consejo para el equipo si lo hay. */
  yes: Array<{ question: string; detail: string; report: boolean; staffNote: string }>;
  /** Datos de la ficha que cambiarían con lo que ha firmado. */
  differences: Array<{ label: string; before: string; after: string }>;
}

const FIELDS: Array<{ label: string; key: 'firstName' | 'lastName' | 'birthDate' | 'phone' | 'email' | 'address'; from: keyof SignedRecord['persona'] }> = [
  { label: 'Nombre', key: 'firstName', from: 'nombre' },
  { label: 'Apellidos', key: 'lastName', from: 'apellidos' },
  { label: 'Nacimiento', key: 'birthDate', from: 'nacimiento' },
  { label: 'Teléfono', key: 'phone', from: 'telefono' },
  { label: 'Correo', key: 'email', from: 'correo' },
  { label: 'Dirección', key: 'address', from: 'direccion' },
];

export function reviewPlan(profile: BusinessProfile, record: SignedRecord, client: Client): ReviewPlan {
  const service = serviceOf(profile, record.servicio.clave);
  const { persona, representante: rep } = record;
  const yes = healthYes(record).map((h) => {
    const q = service?.health.find((x) => x.key === h.clave);
    return { question: h.pregunta, detail: h.detalle, report: q?.level === 'informe', staffNote: q?.staffNote ?? '' };
  });
  const items: ReviewItem[] = [
    { key: 'identidad', label: `He visto su documento original (${persona.documento}) y es ${personName(record)}, nacido/a el ${fmtDate(persona.nacimiento)}.` },
  ];
  if (rep) {
    items.push({ key: 'representante', label: `He visto el documento original de ${rep.nombre} (${rep.documento}), que firma como ${rep.relacion.toLowerCase()}.` });
    items.push(rep.motivo === 'menor'
      ? { key: 'parentesco', label: 'Me ha enseñado algo que demuestra que es su madre, padre o tutor legal (libro de familia, certificado o resolución).' }
      : { key: 'parentesco', label: 'Me ha enseñado el documento que le permite representarle (resolución judicial, poder notarial o medida de apoyo).' });
    if (rep.motivo === 'menor' && persona.edad < 16) items.push({ key: 'madurez', label: 'Tengo el escrito de madurez firmado por su madre, padre o tutor (obligatorio por debajo de 16 años) y lo guardo con el expediente.' });
  }
  items.push({ key: 'salud', label: 'He repasado con la persona su cuestionario de salud y le he resuelto las dudas.' });
  if (yes.some((h) => h.report)) items.push({ key: 'informe', label: 'He visto el informe médico que autoriza el tratamiento por escrito.' });
  for (const c of service?.staffChecks ?? []) items.push({ key: `servicio_${c.key}`, label: c.label });

  // Una ficha recién creada tiene los mismos datos: solo hay diferencias con un cliente que vuelve. Los de una ficha
  // bloqueada no se enseñan: se empieza de cero con lo que ha firmado ahora.
  const differences = isBlocked(client) ? [] : FIELDS.flatMap(({ label, key, from }) => {
    const after = String(persona[from]);
    const show = (v: string): string => (key === 'birthDate' ? fmtDate(v) : v);
    // Un dato que esta vez no ha dado (correo, dirección) no borra el que ya había.
    return after && after !== client[key] ? [{ label, before: show(client[key]) || '(vacío)', after: show(after) }] : [];
  });
  return { items, yes, differences };
}

/** La ficha con los datos firmados, ya comprobados. */
function verifiedClient(client: Client, consent: Consent, record: SignedRecord, update: boolean, at: string): Client {
  // Si pidió que se borraran sus datos y ahora vuelve, la ficha se abre aquí, al comprobar que es ella (blocking.ts).
  const next: Client = { ...client, verifiedAt: at, lang: record.idioma, updatedAt: at };
  if (update || isBlocked(client)) for (const { key, from } of FIELDS) if (record.persona[from]) next[key] = String(record.persona[from]);
  // Vale la última decisión sobre las promociones: si se dio de baja después de firmar, sigue de baja.
  const decidedLater = client.marketingAt !== null && client.marketingAt > consent.signedAt;
  if (!decidedLater && consent.permissions.marketing !== client.marketing) {
    Object.assign(next, { marketing: consent.permissions.marketing, marketingAt: at, marketingSource: 'formulario' });
  }
  return next;
}

export type ReviewResult = { errors: FormErrors } | { event: ConsentEvent; client: Client };

/** «Todo correcto: se puede empezar». */
export async function completeReview(deps: Deps, consent: Consent, rawBody: unknown, actor: Actor, now = new Date()): Promise<ReviewResult> {
  const body = obj(rawBody);
  const [signed, client] = await Promise.all([deps.store.signedRecord(consent), deps.store.clientById(consent.studioId, consent.clientId)]);
  if (!signed || !client) throw new Error('Consentimiento sin copia firmada o sin ficha');
  const plan = reviewPlan(deps.profile, signed.record, client);
  const errors: FormErrors = {};
  for (const item of plan.items) if (body[item.key] !== 'on') errors[item.key] = 'Falta esta comprobación';
  const note = str(body.valoracion, 1000);
  if (plan.yes.length && !note) errors.valoracion = 'Escribe por qué se puede hacer o con qué precauciones';
  if (Object.keys(errors).length) return { errors };

  const at = now.toISOString();
  const update = body.actualizar !== 'no';
  const updated = verifiedClient(client, consent, signed.record, update, at);
  const event = await deps.store.addEvent(consent, {
    from: ['pendiente', 'aplazado'], status: 'listo', client: updated,
    event: {
      kind: 'comprobado', at, actor,
      data: {
        comprobaciones: plan.items.map((i) => i.label),
        ...(note ? { valoracion_salud: note } : {}),
        ...(plan.differences.length ? { ficha: update ? 'actualizada con los datos firmados' : 'sin cambios' } : {}),
      },
    },
  });
  return { event, client: updated };
}

/** «Hoy no se hace»: queda por qué y se puede volver a comprobar otro día. */
export async function postpone(deps: Deps, consent: Consent, rawBody: unknown, actor: Actor, now = new Date()): Promise<{ errors: FormErrors } | { event: ConsentEvent }> {
  const motivo = str(obj(rawBody).motivo, 1000);
  if (!motivo) return { errors: { motivo: 'Escribe por qué no se hace hoy' } };
  const event = await deps.store.addEvent(consent, {
    from: ['pendiente', 'aplazado', 'listo'], status: 'aplazado', event: { kind: 'aplazado', at: now.toISOString(), actor, data: { motivo } },
  });
  return { event };
}
