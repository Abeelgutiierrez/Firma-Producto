/* Recuadro de firma: guarda el trazo como puntos {w, h, strokes}. Ni presión ni velocidad: serían datos biométricos. */
(() => {
  'use strict';

  class SignaturePad {
    constructor(box, onChange) {
      this.box = box;
      this.canvas = box.querySelector('canvas');
      this.ctx = this.canvas.getContext('2d');
      this.onChange = onChange;
      this.strokes = [];
      this.current = null;
      this.w = 0;
      this.h = 0;
      this.listen();
      this.resize();
    }

    listen() {
      const at = (e) => {
        const r = this.canvas.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
      };
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this.current = [at(e)];
        this.strokes.push(this.current);
        this.box.classList.add('signed');
        this.draw();
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (!this.current) return;
        e.preventDefault();
        for (const ev of e.getCoalescedEvents?.() ?? [e]) {
          const p = at(ev);
          const last = this.current.at(-1);
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1.2) this.current.push(p);
        }
        this.draw();
      });
      const end = () => {
        if (!this.current) return;
        this.current = null;
        this.box.classList.toggle('signed', !this.isEmpty());
        this.onChange();
      };
      this.canvas.addEventListener('pointerup', end);
      this.canvas.addEventListener('pointercancel', end);
      window.addEventListener('resize', () => this.resize());
    }

    /** Al girar el móvil, el trazo se adapta al tamaño nuevo sin deformarse. */
    resize() {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (this.w && this.h && (this.w !== r.width || this.h !== r.height)) {
        const k = Math.min(r.width / this.w, r.height / this.h);
        const dx = (r.width - this.w * k) / 2;
        const dy = (r.height - this.h * k) / 2;
        this.strokes = this.strokes.map((s) => s.map(([x, y]) => [x * k + dx, y * k + dy]));
      }
      this.w = r.width;
      this.h = r.height;
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    draw() {
      const { ctx } = this;
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.strokeStyle = getComputedStyle(this.canvas).color;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of this.strokes) {
        ctx.beginPath();
        ctx.moveTo(...s[0]);
        if (s.length === 1) ctx.lineTo(s[0][0] + 0.5, s[0][1] + 0.5);
        for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(...s[i], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
        if (s.length > 1) ctx.lineTo(...s.at(-1));
        ctx.stroke();
      }
    }

    clear() {
      this.strokes = [];
      this.current = null;
      this.box.classList.remove('signed');
      this.draw();
    }

    isEmpty() {
      return !this.strokes.some((s) => s.length > 1);
    }

    toData() {
      return { w: this.w, h: this.h, strokes: this.strokes };
    }
  }

  window.SignaturePad = SignaturePad;
})();
