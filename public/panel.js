/* Panel del estudio. Todo funciona sin este fichero, salvo añadir filas, imprimir y elegir el logo. */
(() => {
  'use strict';

  // Menú en pantallas pequeñas.
  const menu = document.querySelector('.menu');
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
  });

  // Toda la fila lleva a la ficha, además del enlace.
  document.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-href]');
    if (row && !e.target.closest('a,button,form,input') && !getSelection().toString()) location.href = row.dataset.href;
  });

  for (const b of document.querySelectorAll('[data-print]')) b.addEventListener('click', () => print());

  // Copiar un texto. Si el navegador no deja, queda seleccionado para copiarlo a mano.
  for (const b of document.querySelectorAll('[data-copy]')) {
    b.addEventListener('click', async () => {
      const box = document.getElementById(b.dataset.copy);
      box.select();
      try {
        await navigator.clipboard.writeText(box.value);
        b.textContent = 'Copiado';
      } catch {
        b.textContent = 'Seleccionado: cópialo tú';
      }
    });
  }

  // Productos de la sesión: añadir filas y repetir los usados hace poco.
  const rows = document.querySelector('.products tbody');
  if (rows) {
    const add = () => {
      const row = rows.lastElementChild.cloneNode(true);
      for (const i of row.querySelectorAll('input')) i.value = '';
      rows.append(row);
      return row;
    };
    // Un n.º de registro que no parece de la AEMPS se avisa al escribirlo, sin impedir guardar.
    const notice = document.querySelector('[data-registration]');
    const check = () => {
      if (!notice) return;
      const format = new RegExp(notice.dataset.registration, 'i');
      const odd = [...rows.querySelectorAll('[name="registration[]"]')].some((i) => i.value.trim() && !format.test(i.value.trim()));
      notice.textContent = odd ? notice.dataset.notice : '';
    };
    rows.addEventListener('change', check);
    check();
    const empty = () => [...rows.children].find((r) => [...r.querySelectorAll('input')].every((i) => !i.value));
    document.querySelector('[data-add-product]').addEventListener('click', () => add().querySelector('input').focus());
    for (const b of document.querySelectorAll('[data-product]')) {
      b.addEventListener('click', () => {
        const product = JSON.parse(b.dataset.product);
        const row = empty() ?? add();
        for (const i of row.querySelectorAll('input')) i.value = product[i.name.replace('[]', '')] ?? '';
        b.hidden = true;
        check();
        row.querySelector('input').focus();
      });
    }
  }

  // Ajustes: otra persona del equipo, con sus casillas.
  const team = document.querySelector('.team');
  if (team) {
    document.querySelector('[data-add-person]').addEventListener('click', () => {
      const n = team.children.length;
      const row = team.lastElementChild.cloneNode(true);
      row.setAttribute('aria-label', `Persona ${n + 1}`);
      for (const i of row.querySelectorAll('input')) {
        if (i.type === 'checkbox') {
          i.checked = false;
          i.value = i.value.replace(/^\d+/, String(n));
        } else i.value = '';
      }
      team.append(row);
      row.querySelector('input').focus();
    });
  }

  // Un formulario enviado no se envía dos veces por pulsar dos veces.
  for (const f of document.querySelectorAll('form[method="post"]')) {
    f.addEventListener('submit', () => setTimeout(() => { for (const b of f.querySelectorAll('button:not([type="button"])')) b.disabled = true; }));
  }
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  // Ajustes: logo.
  const file = document.getElementById('logo-file');
  if (file) {
    const data = document.getElementById('logo-data');
    const preview = document.getElementById('logo-preview');
    const remove = document.getElementById('logo-remove');
    const error = document.getElementById('logo-error');
    const showLogo = (src) => {
      data.value = src;
      remove.hidden = !src;
      preview.replaceChildren();
      if (!src) return;
      const img = new Image();
      img.src = src;
      img.alt = 'Logo nuevo';
      preview.append(img);
    };
    file.addEventListener('change', () => {
      const f = file.files[0];
      if (!f) return;
      const tooBig = f.size > 400 * 1024;
      error.textContent = tooBig ? 'El logo pesa más de 400 KB. Elige una imagen más ligera.' : '';
      error.hidden = !tooBig;
      if (tooBig) {
        file.value = '';
        return;
      }
      const reader = new FileReader();
      reader.addEventListener('load', () => showLogo(reader.result));
      reader.readAsDataURL(f);
    });
    remove.addEventListener('click', () => { file.value = ''; showLogo(''); });
  }
})();
