// Comportamiento del panel. Archivo estático para poder usar una CSP sin 'unsafe-inline' (AF-21).
(function () {
  'use strict';

  // Aviso temporal tras una acción.
  var flash = document.querySelector('.flash');
  if (flash) setTimeout(function () { flash.remove(); }, 5000);

  // Filas de tabla que llevan a una ficha.
  document.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,form')) window.location.href = tr.getAttribute('data-href');
  });

  // Botón de imprimir (cartel del QR).
  Array.prototype.forEach.call(document.querySelectorAll('[data-print]'), function (b) {
    b.addEventListener('click', function () { window.print(); });
  });

  // Anexo de tintas: añadir una fila.
  var addInk = document.getElementById('add-ink');
  if (addInk) {
    addInk.addEventListener('click', function () {
      var tb = document.getElementById('inks');
      var tr = tb.rows[tb.rows.length - 1].cloneNode(true);
      Array.prototype.forEach.call(tr.querySelectorAll('input'), function (i) { i.value = ''; });
      tb.appendChild(tr);
      tr.querySelector('input').focus();
    });
  }

  // Ajustes: color y logo.
  var settings = document.getElementById('settings');
  if (settings) {
    var color = settings.querySelector('input[name=color]');
    var code = document.getElementById('color-code');
    color.addEventListener('input', function () { code.textContent = color.value; document.documentElement.style.setProperty('--accent', color.value); });
    Array.prototype.forEach.call(settings.querySelectorAll('[data-color]'), function (b) {
      b.addEventListener('click', function () { color.value = b.getAttribute('data-color'); color.dispatchEvent(new Event('input')); });
    });
    var file = document.getElementById('logo-file');
    var data = document.getElementById('logo-data');
    var prev = document.getElementById('logo-preview');
    var showLogo = function (src) {
      prev.textContent = '';
      if (!src) {
        var none = document.createElement('span');
        none.className = 'muted';
        none.textContent = 'Sin logo';
        prev.appendChild(none);
        return;
      }
      var img = document.createElement('img');
      img.src = src;
      img.className = 'logo-preview-img';
      prev.appendChild(img);
    };
    file.addEventListener('change', function () {
      var f = file.files[0];
      if (!f) return;
      if (f.size > 400 * 1024) { alert('El logo pesa más de 400 KB. Usa una imagen más ligera.'); file.value = ''; return; }
      var r = new FileReader();
      r.onload = function () { data.value = r.result; showLogo(r.result); };
      r.readAsDataURL(f);
    });
    document.getElementById('logo-remove').addEventListener('click', function () { data.value = ''; file.value = ''; showLogo(''); });
  }
})();
