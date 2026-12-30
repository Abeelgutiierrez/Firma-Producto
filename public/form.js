/* Formulario de consentimiento: cinco pasos en la misma página. Aquí solo se avisa pronto de lo que falta:
   el servidor vuelve a comprobarlo todo. Nada sale del dispositivo hasta que la persona firma. */
(() => {
  'use strict';
  const CFG = JSON.parse(document.getElementById('config').textContent);
  const E = CFG.errors;
  const form = document.getElementById('consent');
  const steps = [...form.querySelectorAll('.step')];
  const last = steps.length - 1;
  const next = document.getElementById('next');
  const back = document.getElementById('back');
  const failed = document.getElementById('failed');
  const progress = document.getElementById('progress');
  const left = document.getElementById('left');
  const story = document.querySelector('.story');
  const longDate = (date, timeZone) => new Intl.DateTimeFormat(CFG.lang, { dateStyle: 'long', timeZone }).format(date);
  const DRAFT = 'firma-borrador';
  const start = `/s/${CFG.slug}${CFG.kiosk ? '?modo=mostrador' : ''}`;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pads = null;
  let current = 0;
  let ordered = null;

  // ── Leer el formulario ──────────────────────────────────────────────────
  const service = () => form.querySelector('input[name="service"]:checked')?.value ?? '';
  const block = () => form.querySelector(`.service-fields[data-service="${service()}"]`);
  const find = (name) => block()?.querySelector(`[name="${name}"]`) ?? form.querySelector(`[name="${name}"]`);
  const val = (name) => (find(name)?.value ?? '').trim();
  const on = (name) => find(name)?.checked === true;
  const answer = (key) => form.querySelector(`input[name="health.${key}"]:checked`)?.value ?? null;
  const questions = () => CFG.services[service()]?.health ?? [];

  function birthDate() {
    const [d, m, y] = ['birthDay', 'birthMonth', 'birthYear'].map((n) => Number(val(n)));
    const date = new Date(y, m - 1, d);
    if (!(y > 1900) || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return '';
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function age() {
    const [y, m, d] = birthDate().split('-').map(Number);
    if (!y) return null;
    const t = new Date();
    const before = t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d);
    return t.getFullYear() - y - (before ? 1 : 0);
  }
  /** Por qué firma otra persona con ella: es menor de edad, necesita apoyos o nada. */
  function reason() {
    const a = age();
    return !CFG.adultsOnly && a !== null && a >= 0 && a < 18 ? 'menor' : on('supported') ? 'apoyo' : null;
  }
  const fullName = () => `${val('firstName')} ${val('lastName')}`.trim();

  // ── Comprobar ───────────────────────────────────────────────────────────
  const clean = (v) => v.toUpperCase().replace(/[\s.\-_/]/g, '');
  function documentError(type, value, missing) {
    const doc = clean(value);
    if (!doc) return missing;
    if (type === 'otro') return /^[A-Z0-9]{5,20}$/.test(doc) ? null : E.documentOther;
    const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(doc);
    const ok = m && m[2].length === (m[1] ? 7 : 8) && 'TRWAGMYFPDXBNJZSQVHLCKE'[Number((m[1] ? 'XYZ'.indexOf(m[1]) : '') + m[2]) % 23] === m[3];
    return ok ? null : E.documentDni;
  }

  const CHECKS = [
    (err) => {
      if (!val('firstName')) err.firstName = E.firstName;
      if (!val('lastName')) err.lastName = E.lastName;
      err.document = documentError(val('documentType'), val('document'), E.document);
      const a = age();
      if (a === null || a < 0 || a > 115) err.birthDate = E.birthDate;
      else if (CFG.adultsOnly && a < 18) err.birthDate = E.adultsOnly;
      if (val('phone').replace(/\D/g, '').length < 9) err.phone = E.phone;
      if (val('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val('email'))) err.email = E.email;
      const why = reason();
      if (!why) return;
      if (val('g_name').split(/\s+/).length < 2) err['guardian.name'] = E.guardianName;
      if (!val('g_relation')) err['guardian.relation'] = E.relation;
      err['guardian.document'] = documentError(val('g_documentType'), val('g_document'), E.guardianDocument)
        ?? (clean(val('g_document')) === clean(val('document')) ? E.guardianSame : null);
      if (why === 'menor' && a < 16 && !on('g_maturityCert')) err['guardian.maturityCert'] = E.maturityCert;
    },
    (err) => {
      const s = CFG.services[service()];
      if (!s) err.service = E.service;
      else if (age() !== null && age() < s.minAge) err.service = s.tooYoung;
      if (!s) return;
      if (CFG.artist === null && !val('artist')) err.artist = E.artist;
      if (!val('zone')) err.zone = E.zone;
      if (s.description && !val('description')) err.description = E.description;
      for (const f of s.fields) if (!val(`fields.${f}`)) err[`fields.${f}`] = E.field;
    },
    (err) => {
      for (const q of questions()) {
        if (!answer(q)) err[`health.${q}`] = E.health;
        else if (answer(q) === 'si' && !val(`details.${q}`)) err[`details.${q}`] = E.healthDetail;
      }
    },
    () => {},
    (err) => {
      if (!on('c_read')) err['checks.read'] = E.read;
      if (!on('c_privacy')) err['checks.privacy'] = E.privacy;
      if (on('c_marketing') && !val('email')) err['checks.marketing'] = E.emailForMarketing;
      if (pads.signature.isEmpty()) err.signature = E.signature;
      if (reason() && pads.guardianSignature.isEmpty()) err.guardianSignature = E.guardianSignature;
    },
  ];
  function errorsIn(step) {
    const err = {};
    CHECKS[step](err);
    return Object.fromEntries(Object.entries(err).filter(([, message]) => message));
  }

  const own = (box, selector) => [...box.querySelectorAll(selector)].filter((x) => x.closest('[data-field]') === box);
  function setError(box, message) {
    const p = own(box, '.error')[0];
    if (!p) return;
    p.textContent = message ?? '';
    p.hidden = !message;
    box.classList.toggle('bad', Boolean(message));
    for (const c of own(box, 'input,select,textarea')) {
      if (message) c.setAttribute('aria-invalid', 'true');
      else c.removeAttribute('aria-invalid');
    }
  }
  function showErrors(step, errors) {
    for (const box of steps[step].querySelectorAll('[data-field]')) setError(box, box.closest('[hidden]') ? null : errors[box.dataset.field]);
    const first = [...steps[step].querySelectorAll('.bad')].find((b) => !b.closest('[hidden]'));
    if (!first) return;
    first.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    own(first, 'input:not([disabled]),select,textarea')[0]?.focus({ preventScroll: true });
  }

  // ── Enseñar solo lo que toca ────────────────────────────────────────────
  function sync() {
    const key = service();
    const why = reason();
    const a = age();
    for (const x of form.querySelectorAll('[data-service]')) x.hidden = x.dataset.service !== key;
    for (const x of form.querySelectorAll('[data-minors]')) x.hidden = why !== 'menor';

    for (const radio of form.querySelectorAll('input[name="service"]')) {
      const young = a !== null && a < CFG.services[radio.value].minAge;
      radio.disabled = young;
      if (young && radio.checked) radio.checked = false;
      const note = radio.closest('label').querySelector('.too-young');
      if (note) note.hidden = !young;
    }

    // Las preguntas de salud, en el orden de este servicio. Solo se mueven al cambiar de servicio: hacerlo mientras
    // se contestan quitaría el foco y movería la página.
    const body = steps[2].querySelector('.step-body');
    const wanted = questions();
    if (key !== ordered) {
      for (const q of body.querySelectorAll('.question')) q.hidden = !wanted.includes(q.dataset.question);
      for (const k of wanted) body.append(body.querySelector(`[data-question="${k}"]`));
      ordered = key;
    }
    for (const k of wanted) body.querySelector(`[data-question="${k}"] .detail`).hidden = answer(k) !== 'si';

    const supported = form.querySelector('[data-field="supported"]');
    if (supported) supported.hidden = why === 'menor';
    document.getElementById('guardian').hidden = !why;
    if (why) {
      const g = CFG.guardian[why];
      document.getElementById('guardian-title').textContent = g.title;
      document.getElementById('guardian-lead').textContent = g.lead;
      const relation = find('g_relation');
      if (relation.dataset.reason !== why) {
        while (relation.options.length > 1) relation.remove(1);
        for (const r of g.relations) relation.add(new Option(r, r));
        relation.dataset.reason = why;
      }
      form.querySelector('[data-field="guardian.maturityCert"]').hidden = !(why === 'menor' && a < 16);
    }
    document.getElementById('guardian-signature').hidden = !why;
    if (val('g_name')) document.getElementById('guardianSignature-label').textContent = CFG.text.theirs.replace('{name}', () => val('g_name'));

    tell(key, why);
    point();
  }

  // ── El documento que se va escribiendo ──────────────────────────────────
  const lower = (s) => s.charAt(0).toLocaleLowerCase(CFG.lang) + s.slice(1);
  function tell(key, why) {
    const wanted = questions();
    const answered = wanted.filter((q) => answer(q)).length;
    const words = {
      name: fullName(), document: clean(val('document')), birth: birthDate() && longDate(new Date(birthDate()), 'UTC'), phone: val('phone'),
      guardian: val('g_name'), guardianDocument: clean(val('g_document')),
      service: lower(CFG.services[key]?.label ?? ''), zone: lower(val('zone')), artist: CFG.artist ?? val('artist'),
      answered: String(answered), questions: wanted.length ? String(wanted.length) : '', today: longDate(new Date(), 'Europe/Madrid'),
    };
    for (const b of story.querySelectorAll('[data-word]')) if (b.textContent !== words[b.dataset.word]) b.textContent = words[b.dataset.word];
    story.querySelector('[data-line="guardian"]').hidden = !why;
    const signed = Boolean(pads) && !pads.signature.isEmpty() && !(why && pads.guardianSignature.isEmpty());
    for (const p of story.children) {
      const of = Number(p.dataset.of);
      p.classList.toggle('now', of === current || current === last);
      p.classList.toggle('todo', p.dataset.line === 'sign' ? !signed : p.dataset.line === 'info' ? !on('c_read') : of > current);
    }
    left.hidden = current !== 2;
    left.textContent = answered === wanted.length ? CFG.text.none : CFG.text.left.replace('{n}', wanted.length - answered);
  }

  // ── Señalar la zona en la figura ────────────────────────────────────────
  const same = (a, b) => a.localeCompare(b, CFG.lang, { sensitivity: 'base' }) === 0;
  /** Marca la parte con la que empieza lo escrito. */
  function point() {
    const text = val('zone');
    for (const part of block()?.querySelectorAll('[data-part]') ?? []) {
      const name = part.dataset.part;
      part.classList.toggle('on', same(text.slice(0, name.length), name) && !/^\p{L}/u.test(text.slice(name.length)));
    }
  }
  /** La parte más cercana al dedo: algunas son más finas que una yema. */
  function nearest(svg, e) {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    let best = null;
    for (const part of svg.querySelectorAll('[data-part]')) {
      const n = part.getAttribute('d').match(/[\d.]+/g).map(Number);
      for (let i = 0; i < n.length; i += 4) {
        const [x1, y1, x2, y2] = n.slice(i, i + 4);
        const [dx, dy] = [x2 - x1, y2 - y1];
        const t = Math.max(0, Math.min(1, ((at.x - x1) * dx + (at.y - y1) * dy) / (dx * dx + dy * dy || 1)));
        const gap = Math.hypot(at.x - x1 - t * dx, at.y - y1 - t * dy) - part.getAttribute('stroke-width') / 2;
        if (!best || gap < best.gap) best = { part, gap };
      }
    }
    return best && best.gap < 9 ? best.part : null;
  }
  for (const svg of form.querySelectorAll('[data-figure] svg')) {
    svg.addEventListener('click', (e) => {
      const part = nearest(svg, e);
      if (!part) return;
      const zone = find('zone');
      zone.value = part.dataset.part;
      zone.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  /** Cuánto se puede esconder de la cabecera para que en el móvil solo quede la frase. */
  const fold = () => document.documentElement.style.setProperty('--above', `${story.offsetTop - 14}px`);
  addEventListener('resize', fold);

  function show(step, focus = true) {
    // Si vuelve atrás después de firmar, puede cambiar lo que firmó: la firma se borra.
    if (current === last && step !== last && pads) for (const p of Object.values(pads)) p.clear();
    current = step;
    sync();
    steps.forEach((s, i) => { s.hidden = i !== step; });
    progress.textContent = CFG.steps[step];
    document.querySelectorAll('.bars i').forEach((bar, i) => bar.classList.toggle('on', i <= step));
    back.hidden = step === 0;
    next.textContent = step === last ? CFG.text.submit : CFG.text.next;
    failed.hidden = true;
    if (step === last) {
      pads ??= Object.fromEntries(['signature', 'guardianSignature'].map((k) => [k, new window.SignaturePad(
        document.getElementById(`${k}-pad`), () => { setError(form.querySelector(`[data-field="${k}"]`), null); sync(); })]));
      for (const p of Object.values(pads)) p.resize();
      for (const el of document.querySelectorAll('[data-today]')) el.textContent = longDate(new Date(), 'Europe/Madrid');
    }
    fold();
    if (!focus) return;
    window.scrollTo(0, 0);
    document.getElementById(`step-${step}`).focus({ preventScroll: true });
  }

  /** Cada paso es una entrada del historial: el botón «atrás» del móvil vuelve al paso anterior, no sale del formulario. */
  function go(step) {
    history.pushState({ step }, '');
    show(step);
  }

  // ── Enviar ──────────────────────────────────────────────────────────────
  function payload() {
    const why = reason();
    const keys = questions();
    const extra = [...(block()?.querySelectorAll('[name^="fields."]') ?? [])];
    return {
      lang: CFG.lang, kiosk: CFG.kiosk,
      firstName: val('firstName'), lastName: val('lastName'), documentType: val('documentType'), document: val('document'),
      birthDate: birthDate(), phone: val('phone'), email: val('email'), address: val('address'),
      supported: why === 'apoyo',
      ...(why ? { guardian: { name: val('g_name'), documentType: val('g_documentType'), document: val('g_document'), relation: val('g_relation'), maturityCert: on('g_maturityCert') } } : {}),
      service: service(), artist: CFG.artist ?? val('artist'), zone: val('zone'), description: val('description'),
      fields: Object.fromEntries(extra.map((f) => [f.name.slice(7), f.value.trim()])),
      health: Object.fromEntries(keys.map((k) => [k, answer(k) === 'si' ? true : answer(k) === 'no' ? false : null])),
      details: Object.fromEntries(keys.filter((k) => answer(k) === 'si').map((k) => [k, val(`details.${k}`)])),
      checks: { read: on('c_read'), privacy: on('c_privacy'), marketing: on('c_marketing'), images: on('c_images') },
      signature: pads.signature.toData(),
      ...(why ? { guardianSignature: pads.guardianSignature.toData() } : {}),
    };
  }

  function fail(message) {
    failed.textContent = message;
    failed.hidden = false;
    next.disabled = false;
    next.textContent = CFG.text.submit;
  }
  /** Lleva al primer paso con errores y los enseña. */
  function review(errors) {
    const fields = Object.keys(errors);
    const step = steps.findIndex((s) => [...s.querySelectorAll('[data-field]')].some((b) => fields.includes(b.dataset.field)));
    if (step === -1) return fail(CFG.text.other);
    next.disabled = false;
    if (step !== current) go(step);
    showErrors(step, errors);
    failed.textContent = CFG.text.review;
    failed.hidden = false;
  }

  async function submit() {
    for (let i = 0; i < last; i++) {
      const errors = errorsIn(i);
      if (Object.keys(errors).length) return review(errors);
    }
    next.disabled = true;
    next.textContent = CFG.text.sending;
    let res;
    let body;
    try {
      res = await fetch(`/api/s/${CFG.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) });
      body = await res.json();
    } catch {
      // Sin conexión, o la respuesta se ha perdido a medias. Se puede repetir: el servidor reconoce el mismo envío.
      return fail(CFG.text.network);
    }
    if (res.ok) return location.replace(body.redirect);
    if (body.errors) return review(body.errors);
    return fail(res.status === 429 ? CFG.text.tooMany : CFG.text.other);
  }

  next.addEventListener('click', () => {
    const errors = errorsIn(current);
    showErrors(current, errors);
    if (Object.keys(errors).length) return;
    if (current === last) submit();
    else go(current + 1);
  });
  back.addEventListener('click', () => history.back());
  window.addEventListener('popstate', (e) => show(Math.min(e.state?.step ?? 0, last)));

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('input:not([type="checkbox"],[type="radio"])')) return;
    e.preventDefault();
    next.click();
  });
  for (const type of ['input', 'change']) {
    form.addEventListener(type, (e) => {
      const box = e.target.closest('[data-field]');
      if (box?.classList.contains('bad')) setError(box, null);
      sync();
    });
  }
  for (const b of form.querySelectorAll('[data-clear]')) b.addEventListener('click', () => { pads[b.dataset.clear].clear(); sync(); });

  // ── Cambiar de idioma sin perder lo escrito ─────────────────────────────
  // Se guarda un instante en la pestaña y se borra al cargar la página en el otro idioma. Lo que se acepta y la
  // firma no se guardan: hay que leerlos en el idioma nuevo.
  const saved = () => [...form.elements].filter((x) => x.id && !x.id.startsWith('checks.') && x.type !== 'button');
  const radios = () => [...form.querySelectorAll('input[type="radio"]')];
  for (const a of document.querySelectorAll('.langs a')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const fields = saved().map((x) => [x.id, x.type === 'checkbox' ? x.checked : x.tagName === 'SELECT' ? x.selectedIndex : x.value]);
      sessionStorage.setItem(DRAFT, JSON.stringify({ step: current, fields, radios: radios().filter((r) => r.checked).map((r) => [r.name, r.value]) }));
      location.replace(a.href);
    });
  }
  function restore() {
    const text = sessionStorage.getItem(DRAFT);
    sessionStorage.removeItem(DRAFT);
    if (!text) return 0;
    const draft = JSON.parse(text);
    const fill = () => {
      const chosen = new Map(draft.radios);
      for (const r of radios()) if (chosen.get(r.name) === r.value) r.checked = true;
      const values = new Map(draft.fields);
      for (const x of saved()) {
        const v = values.get(x.id);
        if (v === undefined) continue;
        if (x.type === 'checkbox') x.checked = v;
        else if (x.tagName === 'SELECT') x.selectedIndex = v;
        else x.value = v;
      }
    };
    fill();
    sync();
    fill(); // las relaciones de quien representa solo existen después de saber la edad
    return Math.min(draft.step, last);
  }

  // ── Tableta del mostrador: si nadie la toca, se borra lo escrito ────────
  function watchIdle() {
    const dialog = document.getElementById('idle');
    const text = document.getElementById('idle-text');
    let seen = Date.now();
    let touched = false;
    for (const type of ['pointerdown', 'keydown', 'input', 'scroll']) {
      addEventListener(type, () => { touched = true; if (!dialog.open) seen = Date.now(); }, { passive: true, capture: true });
    }
    const stay = () => { seen = Date.now(); if (dialog.open) dialog.close(); };
    dialog.querySelector('button').addEventListener('click', stay);
    dialog.addEventListener('cancel', stay);
    setInterval(() => {
      if (!touched) return;
      const left = Math.ceil(CFG.idle - (Date.now() - seen) / 1000);
      if (left <= 0) {
        form.reset();
        location.replace(start);
      } else if (left <= 30) {
        text.textContent = CFG.text.idle.replace('{n}', left);
        if (!dialog.open) dialog.showModal();
      }
    }, 1000);
  }

  // Si el navegador recupera la página de su memoria, no debe enseñar lo que escribió otra persona.
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  form.hidden = false;
  const first = restore();
  history.replaceState({ step: 0 }, '');
  for (let i = 1; i <= first; i++) history.pushState({ step: i }, '');
  show(first, first > 0);
  if (CFG.kiosk) watchIdle();
})();
