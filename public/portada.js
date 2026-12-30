/* Portada: la firma de prueba del móvil. Se dibuja aquí y no sale del navegador. */
(() => {
  'use strict';

  const stage = document.querySelector('[data-stage]');
  const find = (name) => stage.querySelector(`[data-${name}]`);
  const [pad, button, clear, own, time, hint] = ['pad', 'sign', 'clear', 'own', 'time', 'try'].map(find);
  const lines = [...own.querySelectorAll('path')];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const papers = window.anaxPapers(stage, still);
  const seen = new Set();
  let strokes = [];
  let current = null;
  let timer = 0;

  const label = (signed) => { button.textContent = signed ? button.dataset.done : button.dataset.todo; };
  const stamp = () => {
    const now = new Date();
    time.textContent = `${now.toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short', year: 'numeric' })}, ${now.toLocaleTimeString('es', { hour12: false })}`;
  };
  const sign = () => { stamp(); stage.classList.add('signed'); label(true); };
  const draw = () => {
    const d = strokes.map((s) => {
      const [first, ...rest] = s;
      const curve = rest.map(([x, y], i) => { const [px, py] = s[i]; return `Q${px} ${py} ${(px + x) / 2} ${(py + y) / 2}`; }).join('');
      return `M${first[0]} ${first[1]}l.1 0${curve}`;
    }).join('') || 'M0 0';
    for (const l of lines) l.setAttribute('d', d);
  };
  const reset = async () => {
    clearTimeout(timer);
    strokes = [];
    draw();
    stage.classList.add('mine');
    stage.classList.remove('signed');
    label(false);
    (await papers).back();
  };

  // Se escribe sola al llegar; después firma quien quiera.
  hint.hidden = false;
  clear.hidden = false;
  if (still) stamp();
  else {
    stage.classList.remove('signed');
    label(false);
    timer = setTimeout(sign, 4100);
  }

  // offsetX ya descuenta la inclinación del móvil.
  const at = (e) => [Math.round(e.offsetX / pad.clientWidth * 2400) / 10, Math.round(e.offsetY / pad.clientHeight * 1120) / 10];
  const touch = pad.querySelector('.touch');
  touch.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (!stage.classList.contains('mine') || stage.classList.contains('signed')) reset();
    touch.setPointerCapture(e.pointerId);
    current = [at(e)];
    strokes.push(current);
    draw();
  });
  touch.addEventListener('pointermove', (e) => { if (current) { current.push(at(e)); draw(); } });
  for (const type of ['pointerup', 'pointercancel']) touch.addEventListener(type, () => { current = null; });

  button.addEventListener('click', async () => {
    if (stage.classList.contains('signed')) return;
    clearTimeout(timer);
    if (!strokes.length) stage.classList.remove('mine'); // con el teclado: vuelve la firma de muestra
    sign();
    (await papers).sweep();
  });
  clear.addEventListener('click', reset);

  const reveal = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting && !seen.has(e.target)) { seen.add(e.target); e.target.classList.add('seen'); reveal.unobserve(e.target); }
  }, { threshold: .3 });
  for (const el of document.querySelectorAll('[data-reveal]')) { el.classList.add('waiting'); reveal.observe(el); }
})();
