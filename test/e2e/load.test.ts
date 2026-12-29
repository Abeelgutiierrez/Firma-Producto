// AF-39 · Muchas firmas a la vez, con el perfil que haya en negocio/. Solo datos ficticios.
// Cada persona recorre el camino entero (firma → comprobación → sesión → «no se ha cambiado») y al final se busca
// lo que no puede pasar nunca: una firma perdida, repetida o con datos de otra persona.
//   npm run carga              (40 personas, como en el CI)
//   CARGA=1000 npm run carga   (las que hagan falta; A_LA_VEZ=100, cuántas en el mismo momento)
import assert from 'node:assert/strict';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, before, describe, it } from 'node:test';
import { birthIn, fakeDni, fakeSignature, fieldAnswers, healthAnswers } from '../../scripts/seed.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { dict } from '../../src/i18n/index.js';
import { activeProfile } from '../../src/profile/active.js';
import type { Lang, ServiceDefinition } from '../../src/profile/types.js';
import { current, reviewBody } from '../helpers.js';
import type { Body, TestDeps } from '../helpers.js';
import { pdfText } from '../pdf.js';
import { startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

const PEOPLE = Number(process.env.CARGA) || 40;
/** Cuántas personas hacen algo en el mismo momento. */
const AT_ONCE = Number(process.env.A_LA_VEZ) || 20;
const profile = activeProfile(path.resolve('negocio/marca'));

interface Person { n: number; ip: string; lastName: string; document: string; lang: Lang; service: ServiceDefinition; kind: 'adulta' | 'menor' | 'con apoyo'; kiosk: boolean; body: Body }

/** Un apellido distinto por persona, sin cifras: «Prova Baca». */
const surname = (n: number): string => 'Prova B' + [...String(n).padStart(4, '0')].map((d) => ['a', 'e', 'i', 'o', 'u', 'ca', 'ne', 'mi', 'ro', 'tu'][Number(d)]).join('');

function person(n: number): Person {
  const service = profile.services[n % profile.services.length] as ServiceDefinition;
  const lang = profile.languages[Math.floor(n / profile.services.length) % profile.languages.length] as Lang;
  const kind = n % 10 === 3 && service.minAge <= 15 ? 'menor' : n % 10 === 6 ? 'con apoyo' : 'adulta';
  const age = kind === 'menor' ? 15 : 20 + (n % 50);
  const yes = n % 4 ? [] : service.health.filter((_, i) => i % 3 === 0).map((h) => h.key);
  const document = fakeDni(20000000 + n);
  const lastName = surname(n);
  const kiosk = n % 5 === 0;
  const words = dict(lang).form.guardian;
  return {
    n, ip: `198.51.${Math.floor(n / 250)}.${(n % 250) + 1}`, lastName, document, lang, service, kind, kiosk,
    body: {
      lang, kiosk, firstName: 'Ona', lastName, documentType: 'dni', document, birthDate: birthIn(-20, age),
      email: `persona${n}@persona.example`, phone: '600 000 000', address: '', supported: kind === 'con apoyo',
      guardian: kind === 'adulta' ? null : { name: `Tutora ${lastName}`, documentType: 'dni', document: fakeDni(50000000 + n), relation: (kind === 'menor' ? words.minorRelations : words.supportRelations)[0], maturityCert: kind === 'menor' },
      service: service.key, zone: 'Zona ficticia', description: `Trabajo de ${lastName}`, artist: 'Artista Uno',
      fields: fieldAnswers(service.fields), health: healthAnswers(service, yes), details: Object.fromEntries(yes.map((k) => [k, `Explicación de ${lastName}`])),
      checks: { read: true, privacy: true, marketing: profile.options.marketing && n % 2 === 0, images: false },
      signature: fakeSignature(n + 1), guardianSignature: kind === 'adulta' ? null : fakeSignature(n + 5000),
    },
  };
}

function sessionForm(service: ServiceDefinition, lot: string): FormData {
  const { products, fields } = service.work;
  const cells: Record<string, string> = { brand: 'Marca Ficticia', name: 'Producto ficticio', lot, expiry: '2099-12-31', registration: '900-PE' };
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()), applicator: 'Artista Uno', more: 'no', notes: '', healthOk: 'on',
    ...(products ? Object.fromEntries(Object.keys(products.columns).map((c) => [`${c}[]`, cells[c] ?? ''])) : {}),
    ...Object.fromEntries(Object.entries(fieldAnswers(fields)).map(([k, v]) => [`f_${k}`, v])),
  };
}

/** Hace la tarea con todos, unos cuantos a la vez, y dice lo que ha tardado cada una. */
async function all<T>(what: string, items: readonly T[], task: (item: T) => Promise<void>): Promise<number[]> {
  const times: number[] = [];
  const queue = [...items];
  const start = performance.now();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      const t = performance.now();
      await task(item);
      times.push(performance.now() - t);
    }
  }));
  times.sort((a, b) => a - b);
  const at = (q: number): number => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0);
  const total = (performance.now() - start) / 1000;
  console.log(`  ${what}: ${items.length} en ${total.toFixed(1)} s (${(items.length / total).toFixed(0)}/s), ${AT_ONCE} a la vez; la mitad tarda menos de ${at(0.5)} ms, el 95 % menos de ${at(0.95)} ms, la peor ${at(1)} ms`);
  return times;
}

describe(`${PEOPLE} personas firmando a la vez (AF-39)`, () => {
  let app: TestApp;
  let deps: TestDeps;
  const people = Array.from({ length: PEOPLE }, (_, n) => person(n));
  const ids = new Map<number, string>();
  const slug = profile.singleStudio ?? 'estudio-prueba';
  const idOf = (p: Person): string => {
    const found = ids.get(p.n);
    assert.ok(found, `se ha perdido la firma de ${p.lastName}`);
    return found;
  };

  before(async () => {
    app = await startApp({ profile, config: { trustProxy: true }, studio: { slug, services: profile.services.map((s) => s.key) } });
    deps = { ...app.deps, profile };
    await app.login('dueño');
  });
  after(() => app.close());

  it('todas abren el formulario y firman, aunque pulsen dos veces', async () => {
    await all('Abrir el formulario', people, async (p) => {
      const res = await app.req(`/s/${slug}?lang=${p.lang}`);
      assert.equal(res.status, 200);
      await res.text();
    });
    await all('Firmar', people, async (p) => {
      const send = (): Promise<Response> => app.send(slug, p.body, { 'X-Forwarded-For': p.ip });
      const answers = await Promise.all(p.n % 7 === 0 ? [send(), send()] : [send()]);
      for (const res of answers) assert.equal(res.status, 201, `${p.lastName} (${p.service.key}, ${p.kind}): ${await res.clone().text()}`);
      if (p.kiosk) return;
      const { redirect } = await (answers[0] as Response).json() as { redirect: string };
      const page = await app.text(redirect);
      assert.ok(page.includes(`persona${p.n}@persona.example`), 'la página de gracias es la suya');
    });
    await app.idle();
  });

  it('no falta ni sobra ninguna, y cada una lleva sus datos y su firma', async () => {
    const consents = await deps.store.consentsOf(app.studio.id);
    assert.equal(consents.length, PEOPLE);
    for (const c of consents) {
      const signed = await deps.store.signedRecord(c);
      const p = people.find((x) => x.document === signed?.record.persona.documento);
      assert.ok(signed && p && !ids.has(p.n), 'una firma por persona');
      ids.set(p.n, c.id);
      const text = JSON.stringify(signed.record);
      assert.ok(text.includes(p.lastName) && c.service === p.service.key && c.lang === p.lang, p.lastName);
      for (const other of [people[p.n - 1], people[p.n + 1]]) if (other) assert.ok(!text.includes(other.document) && !text.includes(other.lastName), 'no lleva nada de otra persona');
    }
    await all('Leer el PDF firmado', people, async (p) => {
      const res = await app.req(`/panel/consentimientos/${idOf(p)}/documentos/${idOf(p)}.pdf`);
      assert.equal(res.status, 200);
      const text = await pdfText(new Uint8Array(await res.arrayBuffer()));
      assert.ok(text.includes(p.document) && text.includes(p.lastName), p.lastName);
      if (p.kind !== 'adulta') assert.ok(text.includes(fakeDni(50000000 + p.n)), 'y los de quien le acompaña');
    });
  });

  it('el equipo las comprueba y registra las sesiones, varias a la vez', async () => {
    await all('Comprobar a la persona', people, async (p) => {
      const consent = await current(deps, { id: idOf(p) } as never);
      const res = await app.post(`/panel/consentimientos/${consent.id}/comprobar`, { ...(await reviewBody(deps, consent)), valoracion: 'Valoración ficticia' });
      assert.equal(res.status, 303, p.lastName);
    });
    await all('Registrar la sesión', people, async (p) => {
      const res = await app.post(`/panel/consentimientos/${idOf(p)}/sesion`, sessionForm(p.service, `L-${p.n}`));
      assert.equal(res.status, 303, `${p.lastName}: ${/<p class="error"[^>]*>[^<]+/.exec(await res.text())?.[0] ?? ''}`);
    });
    await app.idle();
  });

  it('a cada persona le llega solo lo suyo', () => {
    for (const p of people) {
      const mails = app.mailer.sent.filter((m) => m.to === `persona${p.n}@persona.example`);
      assert.equal(mails.length, 2, `${p.lastName}: la copia y el justificante, una vez`);
    }
    assert.equal(app.mailer.sent.length, PEOPLE * 2);
  });

  it('al final no se ha cambiado nada en ninguna', async () => {
    await all('Comprobar que no se ha cambiado', people, async (p) => {
      const consent = await current(deps, { id: idOf(p) } as never);
      assert.equal(consent.status, 'terminado', p.lastName);
      const report = await verifyConsent(deps, consent);
      assert.ok(report.ok, `${p.lastName}: ${JSON.stringify(report.checks)}`);
    });
  });

  it('el panel sigue yendo rápido con todas dentro', async () => {
    const last = people.at(-1) as Person;
    for (const p of ['/panel', '/panel/consentimientos', '/panel/clientes', '/panel/registro', `/panel/consentimientos?q=${last.document}`, `/panel/consentimientos/${idOf(last)}?verificar=1`]) {
      const t = performance.now();
      const page = await app.text(p);
      const ms = performance.now() - t;
      if (p.includes('q=')) assert.ok(page.includes(last.lastName), 'la búsqueda la encuentra');
      console.log(`  ${p.replace(/cs_\w+/, '…').replace(last.document, '…')}: ${Math.round(ms)} ms`);
      assert.ok(ms < 3000, `${p} tarda ${Math.round(ms)} ms`);
    }
  });
});
