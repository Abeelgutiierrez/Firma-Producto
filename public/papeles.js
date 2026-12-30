/* Los consentimientos en papel que vuelan por la portada. WebGL a mano: hojas que se curvan, con luz de arriba a la derecha.
   Un lienzo va detrás del móvil y otro delante. Se paran solos: solo se mueven al llegar, al desplazar la página o al firmar. */
(() => {
  'use strict';

  const VERTEX = `#version 300 es
  in vec2 at; uniform vec3 pos; uniform mat3 rot; uniform vec4 bend; uniform vec4 view; uniform float size;
  out vec2 uv; out vec3 normal;
  vec3 paper(vec2 p) {
    vec2 d = vec2(cos(bend.x), sin(bend.x)), n = vec2(-d.y, d.x);
    float s = dot(p, d), t = dot(p, n), k = bend.y;
    vec2 q = d * sin(k * s) / k + n * t;
    return vec3(q, (1. - cos(k * s)) / k + bend.w * sin(t * 5. + s * 3. + bend.z));
  }
  void main() {
    vec2 p = at * vec2(.7071, 1.);
    vec3 a = paper(p), b = paper(p + vec2(.01, 0.)), c = paper(p + vec2(0., .01));
    normal = rot * normalize(cross(b - a, c - a));
    vec3 w = rot * a * size + pos;
    float persp = 1. / (1. - w.z * .45);
    uv = at + .5;
    gl_Position = vec4((view.xy + w.xy * persp * view.z / vec2(view.w, 1.)), -w.z * .3, 1.);
  }`;
  const FRAGMENT = `#version 300 es
  precision highp float;
  in vec2 uv; in vec3 normal; uniform sampler2D ink; uniform vec2 look; out vec4 color;
  void main() {
    vec3 n = normalize(normal); bool face = n.z > 0.; if (!face) n = -n;
    float light = dot(n, normalize(vec3(.55, .6, .6)));
    vec3 tone = mix(vec3(.68, .74, .87), vec3(1.), smoothstep(-.15, .85, light));
    float text = texture(ink, vec2(uv.x, 1. - uv.y), look.x).r;
    float mark = face ? text : mix(1., text, .13);
    vec3 c = tone * mix(vec3(.30, .33, .42), vec3(1.), mark);
    c = mix(c, vec3(.77, .82, .93), look.y);
    color = vec4(c, 1.);
  }`;

  /* x, y y z respecto al móvil, en alturas de móvil; tamaño; giro en x, y, z; dirección y fuerza de la curva. */
  const BACK = [
    [-.50, .36, -.5, .30, -.5, .5, .5, .3, 2.6], [.50, .42, -.6, .34, .4, -.6, -.4, 1.2, 2.2], [.62, .02, -.8, .30, -.3, .7, .9, .5, 2.8],
    [-.44, -.10, -.7, .30, .6, .4, -.5, 1.4, 2.4], [.50, -.40, -.4, .34, -.6, -.3, .3, .2, 2.0], [.18, .54, -.9, .28, .9, .2, 1.1, .9, 3.0],
    [.88, .26, -1., .32, .3, -.8, .2, 1.1, 2.4], [-.62, -.48, -.9, .28, -.8, .5, 1.3, .4, 2.6], [.92, -.24, -1.1, .30, .5, .6, -.8, .8, 2.2],
    [-.26, .58, -1.1, .26, -.4, -.7, -1., .2, 2.8], [-.74, .14, -.8, .30, .5, -.5, .8, 1.0, 2.6], [.70, -.50, -.7, .30, .7, .4, -1.2, .6, 2.4],
    [-.98, .44, -1.2, .30, .4, .7, -.6, .3, 2.6], [1.14, .52, -1.3, .30, -.6, -.5, .9, .8, 2.4], [-1.02, -.20, -1.2, .30, -.7, .3, -.9, 1.2, 2.8],
  ];
  const FRONT = [
    [.40, .30, .35, .26, .5, -.5, .5, .6, 2.6], [-.40, -.36, .35, .32, -.6, .5, -.4, 1.0, 2.2], [.46, -.12, .5, .24, .4, .9, -.7, .4, 3.0],
    [-.42, .20, .3, .20, -.8, -.6, .9, 1.3, 2.8],
  ];

  const text = (title) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 724;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 724);
    x.fillStyle = '#000'; x.font = `700 ${title.length > 15 ? 28 : 36}px Unbounded, sans-serif`;
    x.fillText(title, 48, 84);
    x.globalAlpha = .62;
    for (let i = 0, y = 128; y < 590; y += 21, i++) if (i % 7 !== 6) x.fillRect(48, y, i % 7 === 5 ? 210 : 416 - (i * 37 % 40), 7);
    x.globalAlpha = 1; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(60, 670);
    x.bezierCurveTo(90, 590, 110, 600, 90, 660); x.bezierCurveTo(110, 620, 125, 630, 122, 658); x.bezierCurveTo(140, 625, 155, 632, 152, 658); x.lineTo(230, 640);
    x.stroke();
    return c;
  };

  const rotation = (a, b, c) => {
    const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
    return [cb * cc, sa * sb * cc + ca * sc, -ca * sb * cc + sa * sc, -cb * sc, -sa * sb * sc + ca * cc, ca * sb * sc + sa * cc, sb, -sa * cb, ca * cb];
  };

  class Layer {
    constructor(canvas, list, titles) {
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!gl) throw new Error('sin WebGL');
      this.canvas = canvas; this.gl = gl; this.list = list;
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('sin WebGL');
      gl.useProgram(program);
      this.at = (name) => gl.getUniformLocation(program, name);
      this.u = Object.fromEntries(['pos', 'rot', 'bend', 'view', 'size', 'look'].map((n) => [n, this.at(n)]));
      const [w, h] = [14, 18];
      const grid = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [a, b, c, d] = [x / w - .5, (x + 1) / w - .5, y / h - .5, (y + 1) / h - .5];
        grid.push(a, c, b, c, b, d, a, c, b, d, a, d);
      }
      this.count = grid.length / 2;
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'));
      gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
      this.inks = titles.map((t) => {
        const ink = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, ink);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, text(t));
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        return ink;
      });
      gl.enable(gl.DEPTH_TEST);
    }

    draw({ time, open, away, phone }) {
      const { gl, canvas, u } = this;
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const [w, h] = [Math.round(box.width * ratio), Math.round(box.height * ratio)];
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(u.view, (phone.x - box.left) / box.width * 2 - 1, 1 - (phone.y - box.top) / box.height * 2, phone.h / box.height * 2, box.width / box.height);
      const narrow = Math.max(this.list === FRONT ? .94 : 0, Math.min(1, box.width / phone.h / 1.15));
      this.list.forEach(([x, y, z, size, a, b, c, dir, curve], i) => {
        const turn = 1 - open;
        const angle = Math.atan2(y, x * narrow) + turn * 2.4;
        const far = Math.hypot(x * narrow, y) * (.45 + .55 * open) + away * (2.9 + i % 3 * .5);
        const t = time + i * 1.7;
        gl.uniform3f(u.pos, Math.cos(angle) * far + Math.sin(t * .7) * .018, Math.sin(angle) * far + Math.cos(t * .9) * .024 + away * .5, z);
        gl.uniformMatrix3fv(u.rot, false, rotation(a + turn * 2.6 + away * 3 + Math.sin(t * .8) * .12, b - turn * 2 + away * 2 + Math.cos(t * .6) * .14, c + turn * 1.8 + Math.sin(t * .5) * .08));
        gl.uniform4f(u.bend, dir, curve + Math.sin(t) * .5, t, .018);
        gl.uniform1f(u.size, size);
        gl.uniform2f(u.look, Math.abs(z) * 1.6, z < 0 ? Math.min(.5, -z * .36) : 0);
        gl.bindTexture(gl.TEXTURE_2D, this.inks[i % this.inks.length]);
        gl.drawArrays(gl.TRIANGLES, 0, this.count);
      });
    }
  }

  window.anaxPapers = async (stage, still) => {
    const canvases = Object.fromEntries([...document.querySelectorAll('[data-papers]')].map((c) => [c.dataset.papers, c]));
    try { await document.fonts.load('700 36px Unbounded'); } catch (_err) { /* con la letra del sistema también vale */ }
    let layers;
    try {
      const titles = [stage.dataset.paper, stage.dataset.paper2];
      layers = [new Layer(canvases.back, BACK, titles), new Layer(canvases.front, FRONT, titles)];
    } catch (_err) {
      return { sweep() {}, back() {} }; // Sin WebGL la portada se ve igual, sin papeles.
    }
    const state = { time: 0, open: still ? 1 : 0, away: 0, phone: null };
    const begun = performance.now();
    let energy = 1, target = 0, last = begun, frame = 0;
    const ease = (v) => 1 - (1 - v) ** 3;

    const paint = () => {
      // La caja del escenario, no la del móvil: esta última cambia mientras sube.
      const r = stage.getBoundingClientRect();
      const h = stage.querySelector('.phone').offsetHeight;
      state.phone = { x: r.left + r.width / 2, y: r.top + h / 2, h };
      for (const l of layers) l.draw(state);
    };
    const tick = (now) => {
      const dt = Math.min(.05, (now - last) / 1000);
      last = now;
      state.open = ease(Math.min(1, (now - begun) / 3000));
      state.time += dt * 1.6 * energy;
      if (now - begun > 4500) energy *= .5 ** dt;
      state.away += (target - state.away) * Math.min(1, dt * 2.4);
      paint();
      frame = energy > .03 || Math.abs(target - state.away) > .002 ? requestAnimationFrame(tick) : 0;
    };
    const wake = (force) => {
      if (still) return;
      energy = Math.max(energy, force);
      if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
    };
    new ResizeObserver(() => { if (!frame) paint(); }).observe(canvases.back);
    if (still) paint(); else frame = requestAnimationFrame(tick);
    window.addEventListener('scroll', () => { if (window.scrollY < window.innerHeight) wake(.8); }, { passive: true });
    return {
      sweep() { target = 1; if (still) { state.away = 1; paint(); } else wake(1); },
      back() { target = 0; if (still) { state.away = 0; paint(); } else wake(1); },
    };
  };
})();
