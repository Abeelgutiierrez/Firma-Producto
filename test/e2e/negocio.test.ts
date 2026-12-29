// AF-37, AF-44 · Examen del perfil que haya en negocio/: el de la plantilla o, en la rama de un cliente, el suyo.
// Recorre cada servicio en cada idioma como lo haría una persona y el equipo. Si pasa, ese negocio puede salir a producción.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { birthIn, fakeDni, fakeSignature, fieldAnswers, healthAnswers, seed } from '../../scripts/seed.js';
import type { Deps } from '../../src/domain/consents.js';
import { signableTexts } from '../../src/domain/texts.js';
import type { Consent } from '../../src/domain/types.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { activeProfile } from '../../src/profile/active.js';
import { checkProfile } from '../../src/profile/check.js';
import { tr } from '../../src/profile/types.js';
import type { Lang, ServiceDefinition } from '../../src/profile/types.js';
import { current, review } from '../helpers.js';
import type { Body, TestDeps } from '../helpers.js';
import { pdfPages, pdfText } from '../pdf.js';
import { startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

const brandDir = path.resolve('negocio/marca');
const profile = activeProfile(brandDir);
/** Restos de una personalización a medias. */
const LEFTOVERS = /undefined|\[object|\bnull\b|NaN|\{\w+\}|TODO|PENDIENTE DE|Lorem/;
/** Sin los códigos aleatorios de los enlaces y los formularios: por azar pueden contener «NaN» o «TODO». */
const noTokens = (html: string): string => html.replace(/[\w-]{32,}/g, '');

let app: TestApp;
let deps: TestDeps;
before(async () => {
  app = await startApp({
    profile,
    studio: { slug: profile.singleStudio ?? 'estudio-prueba', services: profile.services.map((s) => s.key), color: profile.brand.theme.colors.brand },
  });
  deps = { ...app.deps, profile };
  await app.login('dueño');
});
after(() => app.close());

/** Persona que contesta «Sí» a todo, la mitad de las veces: así salen todas las explicaciones y avisos. */
function body(service: ServiceDefinition, lang: Lang, n: number): Body {
  const yes = n % 2 ? service.health.map((h) => h.key) : [];
  return {
    lang, kiosk: false, firstName: 'Ona', lastName: 'Prova Fictícia', documentType: 'dni', document: fakeDni(7000 + n), birthDate: birthIn(-20, 34),
    email: 'ona@persona.example', phone: '600 000 000', address: 'Carrer Fals, 1', supported: false, guardian: null,
    service: service.key, zone: 'Zona ficticia', description: 'Descripción ficticia', artist: 'Artista Uno',
    fields: fieldAnswers(service.fields), health: healthAnswers(service, yes), details: Object.fromEntries(yes.map((k) => [k, 'Explicación ficticia'])),
    checks: { read: true, privacy: true, marketing: profile.options.marketing, images: profile.options.images }, signature: fakeSignature(n + 1), guardianSignature: null,
  };
}
function sessionForm(service: ServiceDefinition): FormData {
  const { products, fields } = service.work;
  const cells: Record<string, string> = { brand: 'Marca Ficticia', name: 'Producto ficticio', lot: 'L-77', expiry: '2099-12-31', registration: '900-PE' };
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()), applicator: 'Artista Uno', more: 'no', notes: '',
    ...(products ? Object.fromEntries(Object.keys(products.columns).map((c) => [`${c}[]`, cells[c] ?? ''])) : {}),
    ...Object.fromEntries(Object.entries(fieldAnswers(fields)).map(([k, v]) => [`f_${k}`, v])),
  };
}

describe(`el negocio «${profile.brand.name}»`, () => {
  it('su perfil no tiene ningún error', () => {
    const { errors, warnings } = checkProfile(profile, brandDir);
    assert.deepEqual(errors, []);
    for (const w of warnings) console.log(`  aviso: ${w}`);
  });

  it('se sirven su portada, sus colores y sus letras', async () => {
    const home = await app.req('/');
    const page = profile.singleStudio ? await app.text(home.headers.get('location') ?? '/') : await home.text();
    assert.doesNotMatch(noTokens(page), LEFTOVERS);
    const css = await app.text('/tema.css');
    const { theme, logo, logoHeader, logoImage, welcome } = profile.brand;
    assert.ok(css.includes(theme.colors.paper));
    assert.ok(page.includes('aria-label="ANAX"'), 'la marca de ANAX sale siempre');
    const files = [...css.matchAll(/url\("?(\/[^")]+)"?\)/g)].map((m) => m[1] ?? '');
    for (const f of files) assert.equal((await app.req(f)).status, 200, f);
    for (const f of [logo, logoHeader, logoImage, welcome.image?.src]) if (f) assert.equal((await app.req(`/marca/${f}`)).status, 200, f);
  });

  let n = 0;
  for (const service of profile.services) {
    for (const lang of profile.languages) {
      it(`${tr(service.label, 'es')} en ${lang}: formulario, firma, comprobación, sesión, justificante y papel`, async () => {
        const label = tr(service.label, lang);
        const form = await app.text(`/s/${app.studio.slug}?lang=${lang}`);
        assert.ok(form.includes(label), 'sale en el formulario');
        assert.doesNotMatch(noTokens(form.replace(/<script[\s\S]*?<\/script>/g, '')), LEFTOVERS);
        // Los textos que se firman: enteros, sin huecos por rellenar.
        const texts = signableTexts(profile, app.studio, service, lang);
        const { information, minors, declarations, read, privacy, marketing, images } = texts;
        for (const s of [...[...information, minors].flatMap((x) => [x.titulo, x.texto]), ...declarations, read, privacy, marketing, images]) assert.doesNotMatch(s, LEFTOVERS, s.slice(0, 80));

        const res = await app.send(app.studio.slug, body(service, lang, ++n));
        assert.equal(res.status, 201, await res.clone().text());
        const [last] = await deps.db.query<{ id: string }>('SELECT id FROM consents ORDER BY signed_at DESC, id LIMIT 1');
        const consent = await current(deps, { id: last?.id } as Consent);
        const at = `/panel/consentimientos/${consent.id}`;
        for (const p of [`${at}/comprobar`, at]) assert.doesNotMatch(noTokens(await app.text(p)), LEFTOVERS, p);
        await review(deps, consent);
        assert.doesNotMatch(noTokens(await app.text(`${at}/sesion`)), LEFTOVERS);
        const saved = await app.post(`${at}/sesion`, sessionForm(service));
        assert.equal(saved.status, 303, saved.status === 422 ? (/<p class="error"[^>]*>[^<]+/.exec(await saved.text())?.[0] ?? '') : '');
        await app.idle();
        assert.doesNotMatch(noTokens(app.mailer.last.html), LEFTOVERS);

        for (const name of [`${consent.id}.pdf`, `${consent.id}-justificante-1.pdf`]) {
          const pdf = await deps.pdfs.get(consent.id, name);
          assert.ok(pdf, name);
          const text = await pdfText(pdf.bytes);
          assert.ok(text.includes(app.studio.name) && !LEFTOVERS.test(text), `${name}: ${LEFTOVERS.exec(text)?.[0]}`);
        }
        const paper = await app.req(`/panel/papel/${service.key}?lang=${lang}`);
        const pages = await pdfPages(Buffer.from(await paper.arrayBuffer()));
        assert.ok(pages.length >= 2 && pages.length <= 6, `${pages.length} páginas en papel`);
        assert.doesNotMatch(pages.join(' '), LEFTOVERS);
        const report = await verifyConsent(deps, await current(deps, consent));
        assert.ok(report.ok, JSON.stringify(report.checks));
      });
    }
  }

  it('respeta las edades mínimas, y a los menores que sí pueden les pide a su representante', async () => {
    for (const service of profile.services) {
      if (service.minAge <= 0) continue;
      const res = await app.send(app.studio.slug, { ...body(service, 'es', ++n), birthDate: birthIn(10, service.minAge) });
      const { errors } = await res.json() as { errors: Record<string, string> };
      assert.ok(errors.birthDate || errors.service, `${service.key}: dejaría firmar a alguien de ${service.minAge - 1} años`);
    }
    const open = profile.services.find((s) => s.minAge < 17);
    if (!open) return;
    const alone = await app.send(app.studio.slug, { ...body(open, 'es', ++n), birthDate: birthIn(10, 17) });
    assert.ok((await alone.json() as { errors: Record<string, string> }).errors['guardian.name']);
  });

  it('la marca de ANAX sale en todas partes', async () => {
    const s = `/s/${app.studio.slug}`;
    for (const p of [s, `${s}?modo=mostrador`, `${s}/gracias?modo=mostrador`, `${s}/privacidad`, '/panel', '/panel/consentimientos', '/panel/qr', '/panel/ajustes']) {
      assert.ok((await app.text(p)).includes('aria-label="ANAX"'), p);
    }
    const poster = (await app.text('/panel/qr')).split('class="poster"')[1] ?? '';
    assert.ok(poster.includes('aria-label="ANAX"'), 'en el cartel');
    assert.match(app.mailer.last.html, /ANAX<\/b> Firma/, 'en los correos');
    const paper = await app.req(`/panel/papel/${profile.services[0]?.key ?? ''}`);
    for (const page of await pdfPages(Buffer.from(await paper.arrayBuffer()))) assert.ok(page.endsWith('Firma'), 'en cada página de los PDF');
  });

  it('avisos legales, panel y ajustes, sin restos de la plantilla', async () => {
    const s = `/s/${app.studio.slug}`;
    const pages = [`${s}/privacidad`, `${s}/aviso-legal`, '/panel', '/panel/registro', '/panel/qr', '/panel/ajustes', ...(profile.options.marketing ? ['/panel/cumpleanos', '/panel/cumpleanos/vista-previa'] : [])];
    for (const lang of profile.languages) for (const p of pages) {
      // En la plantilla de la felicitación los marcadores son a propósito: los rellena cada envío.
      const text = (await app.text(`${p}?lang=${lang}`)).replace(/\{(nombre|estudio|descuento|codigo|caducidad)\}/g, '');
      assert.doesNotMatch(text, LEFTOVERS, `${p} en ${lang}`);
    }
  });

  it('su demostración entera se carga y todo cuadra', async () => {
    const log = console.log;
    console.log = () => {};
    try {
      await seed({ ...(deps as Deps), baseUrl: deps.baseUrl }, 'clave-de-la-demo-de-prueba');
    } finally {
      console.log = log;
    }
    const studios = await deps.store.listStudios();
    assert.ok(studios.length >= 1);
    const seen = new Set<string>();
    for (const studio of studios) {
      for (const c of await deps.store.consentsOf(studio.id)) {
        seen.add(c.service);
        const report = await verifyConsent(deps, c);
        assert.ok(report.ok, `${c.signerName}: ${JSON.stringify(report.checks)}`);
      }
    }
    assert.ok(seen.size >= Math.min(2, profile.services.length), `servicios con ejemplos: ${[...seen].join()}`);
  });
});
