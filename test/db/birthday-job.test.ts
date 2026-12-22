// AF-15 · Revisión de cumpleaños fiable: una felicitación por cliente y año aunque haya varias instancias,
// reintentos con límite, hora de España y estado de cada ejecución en la base. Solo datos ficticios.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BIRTHDAY_JOB, runBirthdayJob, sendBirthday } from '../../src/domain/email.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import type { Client, MailStatus } from '../../src/domain/types.js';
import { testDeps, testStudio } from '../helpers.js';

/** Mailer de prueba: falla las primeras `failures` veces (Infinity: siempre). */
class FlakyMailer implements Mailer {
  readonly live = true;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  constructor(private failures = 0) {}
  async send(msg: OutgoingMail): Promise<{ status: MailStatus; error?: string }> {
    this.sent.push(msg);
    if (this.failures > 0) {
      this.failures--;
      return { status: 'error', error: 'Proveedor de prueba no disponible' };
    }
    return { status: 'enviado' };
  }
}

const deps = await testDeps();
const studio = testStudio({ id: 'st_job' });
// 15 de junio a las 09:00 en España (07:00 UTC, horario de verano).
const T0 = new Date('2026-06-15T07:00:00Z');
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60000);

function client(n: number, over: Partial<Client> = {}): Client {
  return {
    id: `cl_job${n}`, studioId: studio.id, firstName: `Cliente${n}`, lastName: 'Ficticio', dni: `0000000${n}X`,
    birthDate: '1990-06-15', email: `cliente${n}@persona.example`, phone: '600000000', address: '',
    marketing: true, marketingAt: '2026-01-01T00:00:00Z', marketingSource: 'formulario',
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
  };
}
const commercial = (mailer: Mailer) => ({ store: deps.store, mailer, keys: deps.keys, baseUrl: 'https://firma.example' });
const sends = (clientId: string) => deps.db.query<{ status: string; attempts: number; last_error: string | null; next_attempt_at: unknown }>(
  'SELECT status, attempts, last_error, next_attempt_at FROM birthday_sends WHERE client_id = $1', [clientId]);
const autoMails = async (clientId: string) => (await deps.store.mailsOf(studio.id)).filter((m) => m.clientId === clientId && !m.manual);

beforeEach(async () => {
  await deps.store.reset();
  await deps.store.saveStudio(studio);
  assert.ok(studio.birthday.enabled);
});

describe('revisión de cumpleaños fiable (AF-15)', () => {
  it('con varias instancias a la vez, cada cliente recibe una sola felicitación al año', async () => {
    for (let n = 1; n <= 5; n++) await deps.store.saveClient(client(n));
    const mailer = new FlakyMailer();
    // Cuatro «instancias» lanzan la revisión a la vez sobre la misma base.
    const runs = await Promise.all([1, 2, 3, 4].map(() => runBirthdayJob(commercial(mailer), T0)));
    assert.equal(runs.reduce((a, r) => a + r.sent, 0), 5);
    assert.equal(mailer.sent.length, 5);
    for (let n = 1; n <= 5; n++) assert.equal((await autoMails(`cl_job${n}`)).length, 1);
    // Y más tarde el mismo día, o tras un reinicio, no se repite.
    assert.deepEqual(await runBirthdayJob(commercial(mailer), at(240)), { sent: 0, errors: 0 });
    assert.equal(mailer.sent.length, 5);
  });

  it('la reserva es única por cliente y año en la propia base', async () => {
    await deps.store.saveClient(client(1));
    const key = { studioId: studio.id, clientId: 'cl_job1', year: 2026 };
    const opts = { maxAttempts: 3, staleBefore: at(-30) };
    assert.equal(await deps.store.claimBirthday(key, T0, opts), 1);
    assert.equal(await deps.store.claimBirthday(key, T0, opts), null);
    await assert.rejects(deps.db.query("INSERT INTO birthday_sends (client_id, year, studio_id, status, claimed_at, updated_at) VALUES ('cl_job1', 2026, 'st_job', 'pendiente', now(), now())"));
    assert.equal(await deps.store.claimBirthday({ ...key, year: 2027 }, T0, opts), 1, 'al año siguiente, otra');
  });

  it('reintenta los errores a los 30 y 60 minutos y deja el motivo registrado', async () => {
    await deps.store.saveClient(client(1));
    const mailer = new FlakyMailer(2);
    assert.deepEqual(await runBirthdayJob(commercial(mailer), T0), { sent: 0, errors: 1 });
    let [row] = await sends('cl_job1');
    assert.equal(row?.status, 'error');
    assert.equal(row?.attempts, 1);
    assert.match(row?.last_error ?? '', /no disponible/);

    assert.deepEqual(await runBirthdayJob(commercial(mailer), at(15)), { sent: 0, errors: 0 }, 'antes de tiempo no reintenta');
    assert.deepEqual(await runBirthdayJob(commercial(mailer), at(30)), { sent: 0, errors: 1 });
    assert.deepEqual(await runBirthdayJob(commercial(mailer), at(60)), { sent: 0, errors: 0 }, 'el segundo reintento espera 60 min');
    assert.deepEqual(await runBirthdayJob(commercial(mailer), at(90)), { sent: 1, errors: 0 });
    [row] = await sends('cl_job1');
    assert.equal(row?.status, 'enviado');
    assert.equal(row?.attempts, 3);
    const mails = await autoMails('cl_job1');
    assert.deepEqual(mails.map((m) => m.status).sort(), ['enviado', 'error', 'error'], 'cada intento queda en «Correos enviados»');
  });

  it('tras tres intentos fallidos no insiste más', async () => {
    await deps.store.saveClient(client(1));
    const mailer = new FlakyMailer(Infinity);
    for (const m of [0, 30, 90, 180, 300, 600]) await runBirthdayJob(commercial(mailer), at(m));
    assert.equal(mailer.sent.length, 3);
    const [row] = await sends('cl_job1');
    assert.equal(row?.status, 'error');
    assert.equal(row?.attempts, 3);
    assert.equal(row?.next_attempt_at, null);
  });

  it('retoma una reserva abandonada (instancia caída a medias) pasados 30 minutos', async () => {
    await deps.store.saveClient(client(1));
    await deps.store.claimBirthday({ studioId: studio.id, clientId: 'cl_job1', year: 2026 }, T0, { maxAttempts: 3, staleBefore: at(-30) });
    const mailer = new FlakyMailer();
    assert.equal((await runBirthdayJob(commercial(mailer), at(10))).sent, 0);
    assert.equal((await runBirthdayJob(commercial(mailer), at(31))).sent, 1);
  });

  it('cada ejecución guarda cuándo, cuántos enviados y cuántos errores', async () => {
    await deps.store.saveClient(client(1));
    await deps.store.saveClient(client(2, { birthDate: '1985-06-15' }));
    await runBirthdayJob(commercial(new FlakyMailer(1)), T0);
    const last = await deps.store.lastJobRun(BIRTHDAY_JOB);
    assert.equal(last?.status, 'con_errores');
    assert.equal(last?.sent, 1);
    assert.equal(last?.errors, 1);
    assert.equal(last?.startedAt, T0.toISOString());
    assert.ok(last?.finishedAt);

    // Un fallo de la base o del código queda como ejecución fallida.
    const broken = { ...commercial(new FlakyMailer()), store: Object.assign(Object.create(deps.store) as typeof deps.store, { listStudios: () => Promise.reject(new Error('base caída')) }) };
    await assert.rejects(runBirthdayJob(broken, at(5)), /base caída/);
    const failed = await deps.store.lastJobRun(BIRTHDAY_JOB);
    assert.equal(failed?.status, 'fallida');
    assert.equal(failed?.error, 'base caída');
  });

  it('decide quién cumple hoy con la hora de España, no la del servidor', async () => {
    await deps.store.saveClient(client(1, { birthDate: '1990-03-11' }));
    await deps.store.saveClient(client(2, { birthDate: '1990-03-10' }));
    // 10 de marzo a las 23:30 UTC = 11 de marzo a las 00:30 en España (horario de invierno).
    const mailer = new FlakyMailer();
    assert.equal((await runBirthdayJob(commercial(mailer), new Date('2026-03-10T23:30:00Z'))).sent, 1);
    assert.equal(mailer.sent[0]?.to, 'cliente1@persona.example');
    // 31 de diciembre a las 23:30 UTC ya es 1 de enero en España: cuenta para el año nuevo.
    await deps.store.saveClient(client(3, { birthDate: '1990-01-01' }));
    assert.equal((await runBirthdayJob(commercial(mailer), new Date('2026-12-31T23:30:00Z'))).sent, 1);
    assert.equal((await sends('cl_job3')).length, 1);
    assert.equal((await autoMails('cl_job3'))[0]?.year, 2027);
  });

  it('solo clientes con permiso y correo, y solo estudios con la felicitación activada', async () => {
    await deps.store.saveClient(client(1, { marketing: false }));
    await deps.store.saveClient(client(2, { email: '' }));
    const off = testStudio({ id: 'st_off', slug: 'estudio-apagado', birthday: { ...studio.birthday, enabled: false } });
    await deps.store.saveStudio(off);
    await deps.store.saveClient({ ...client(3), studioId: off.id });
    const mailer = new FlakyMailer();
    assert.deepEqual(await runBirthdayJob(commercial(mailer), T0), { sent: 0, errors: 0 });
    assert.equal(mailer.sent.length, 0);
  });

  it('el envío manual sigue funcionando y no impide la felicitación automática', async () => {
    await deps.store.saveClient(client(1));
    const mailer = new FlakyMailer();
    const manual = await sendBirthday(commercial(mailer), studio, client(1), { manual: true, now: at(-60) });
    assert.ok('msg' in manual && manual.msg.manual);
    assert.equal((await runBirthdayJob(commercial(mailer), T0)).sent, 1);
    assert.equal(mailer.sent.length, 2);
  });
});
