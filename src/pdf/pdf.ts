// Piezas comunes de los PDF (consentimiento y justificante), con pdf-lib y las fuentes estándar.
// El mismo contenido produce siempre los mismos bytes: fechas fijas y sin identificadores al azar.
import { LineCapStyle, PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { parseBody } from '../domain/body.js';
import type { Logo } from '../domain/brand.js';
import { toPrintable } from '../domain/latin.js';
import { signaturePath } from '../domain/signature.js';
import type { Signature } from '../domain/types.js';
import { sha256 } from '../domain/util.js';
import { inkFor } from '../profile/color.js';
import type { Lang } from '../profile/types.js';

const A4: [number, number] = [595.28, 841.89];
const M = 50;
const WIDTH = A4[0] - 2 * M;
const FOOTER = 58;

const INK = rgb(0.043, 0.043, 0.051);
const SOFT = rgb(0.302, 0.318, 0.357);
const LINE = rgb(0.863, 0.875, 0.898);
const BLUE = rgb(0.18, 0.482, 1);

export function clean(text: unknown): string {
  return toPrintable(String(text ?? '').replace(/[\r\t]/g, ' '));
}

function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return INK;
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export interface PdfMeta {
  title: string;
  author: string;
  lang: Lang;
  /** Fecha del documento: la de la firma o la de la sesión. */
  date: Date;
  keywords: string[];
  accent: string;
}

interface TextOptions {
  size?: number;
  bold?: boolean;
  color?: RGB;
  x?: number;
  width?: number;
  gap?: number;
}

export class Writer {
  private readonly pages: PDFPage[] = [];
  private page!: PDFPage;
  private y = 0;

  private constructor(
    private readonly doc: PDFDocument, private readonly regular: PDFFont, private readonly strong: PDFFont,
    private readonly accent: RGB, private readonly accentInk: RGB,
  ) {
    this.newPage();
  }

  static async create(meta: PdfMeta): Promise<Writer> {
    const doc = await PDFDocument.create();
    // showInWindowTitleBar: el lector enseña el título, no el nombre del fichero.
    doc.setTitle(clean(meta.title), { showInWindowTitleBar: true });
    doc.setAuthor(clean(meta.author));
    doc.setCreator('ANAX Firma');
    doc.setProducer('ANAX Firma');
    doc.setKeywords(meta.keywords);
    doc.setCreationDate(meta.date);
    doc.setModificationDate(meta.date);
    doc.catalog.set(PDFName.of('Lang'), PDFString.of(meta.lang));
    const fileId = PDFHexString.of(sha256(meta.keywords.join('\n')).slice(0, 32));
    doc.context.trailerInfo.ID = doc.context.obj([fileId, fileId]);
    return new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold), hexToRgb(meta.accent), hexToRgb(inkFor(meta.accent)));
  }

  private newPage(): void {
    this.page = this.doc.addPage(A4);
    this.pages.push(this.page);
    this.y = A4[1] - M;
  }

  /** Pasa de página si no caben h puntos. */
  private ensure(h: number): void {
    if (this.y - h < FOOTER) this.newPage();
  }

  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const para of clean(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) <= width) {
          line = test;
          continue;
        }
        if (line) lines.push(line);
        // Palabras más largas que la línea (huellas, dispositivos): se cortan.
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width) {
          let i = w.length;
          while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
          lines.push(w.slice(0, i));
          w = w.slice(i);
        }
        line = w;
      }
      lines.push(line);
    }
    return lines;
  }

  private draw(line: string, x: number, y: number, size: number, font = this.regular, color = INK): void {
    if (line) this.page.drawText(line, { x, y, size, font, color });
  }

  text(str: string, { size = 9.5, bold = false, color = INK, x = M, width = WIDTH, gap = 4 }: TextOptions = {}): this {
    const font = bold ? this.strong : this.regular;
    const lh = size * 1.42;
    for (const line of this.wrap(str, font, size, width)) {
      this.ensure(lh);
      this.draw(line, x, this.y - size, size, font, color);
      this.y -= lh;
    }
    this.y -= gap;
    return this;
  }

  soft(str: string, options: TextOptions = {}): this {
    return this.text(str, { size: 8.5, color: SOFT, ...options });
  }

  space(h: number): this {
    this.y -= h;
    return this;
  }

  /** Membrete del estudio y banda del color de la marca con el título del documento y su referencia. */
  async header(h: { logo: Logo | null; name: string; lines: string[]; title: string; reference?: string; note?: string }): Promise<this> {
    const top = this.y;
    const image = h.logo ? await this.embed(h.logo) : null;
    let left = 0;
    if (image) {
      const k = Math.min(48 / image.height, 150 / image.width, 1);
      this.page.drawImage(image, { x: M, y: top - image.height * k, width: image.width * k, height: image.height * k });
      left = image.height * k;
    } else {
      for (const line of this.wrap(h.name, this.strong, 15, WIDTH * 0.5)) {
        this.draw(line, M, top - left - 13, 15, this.strong);
        left += 19;
      }
    }
    // Datos del estudio, a la derecha del logo.
    let right = 0;
    const x = M + WIDTH * 0.55;
    for (const [i, raw] of h.lines.filter(Boolean).entries()) {
      for (const line of this.wrap(raw, i ? this.regular : this.strong, 8.5, WIDTH * 0.45)) {
        this.draw(line, x, top - right - 8, 8.5, i ? this.regular : this.strong, i ? SOFT : INK);
        right += 11.5;
      }
    }
    this.y = top - Math.max(left, right) - 16;
    const reference = clean(h.reference ?? '');
    const refW = this.regular.widthOfTextAtSize(reference, 8.5);
    const lines = this.wrap(h.title.toLocaleUpperCase('es'), this.strong, 11.5, WIDTH - refW - 40);
    const bandH = 20 + lines.length * 15;
    this.page.drawRectangle({ x: M, y: this.y - bandH, width: WIDTH, height: bandH, color: this.accent });
    lines.forEach((line, i) => this.draw(line, M + 12, this.y - 21 - i * 15, 11.5, this.strong, this.accentInk));
    this.draw(reference, A4[0] - M - 12 - refW, this.y - 20.5, 8.5, this.regular, this.accentInk);
    this.y -= bandH + 6;
    if (h.note) this.soft(h.note, { gap: 0 });
    return this;
  }

  private async embed(logo: Logo): Promise<PDFImage | null> {
    try {
      return logo.type === 'png' ? await this.doc.embedPng(logo.bytes) : await this.doc.embedJpg(logo.bytes);
    } catch {
      // Un logo que no se puede leer no impide firmar: sale el nombre.
      return null;
    }
  }

  /** @param keep Espacio que tiene que caber debajo para que el título no se quede solo. */
  heading(str: string, keep = 40): this {
    this.ensure(30 + keep);
    this.y -= 12;
    this.page.drawRectangle({ x: M, y: this.y - 14, width: 3, height: 13, color: this.accent });
    this.draw(clean(str).toLocaleUpperCase('es'), M + 10, this.y - 11, 10, this.strong);
    this.y -= 23;
    return this;
  }

  /** Datos con su etiqueta encima, en columnas. */
  fields(rows: Array<[string, string]>, cols = 2): this {
    const colW = WIDTH / cols;
    const shown = rows.filter(([, v]) => v);
    for (let i = 0; i < shown.length; i += cols) {
      const cells = shown.slice(i, i + cols).map(([label, value]) => ({
        label: this.wrap(label, this.regular, 8, colW - 14), value: this.wrap(value, this.regular, 10, colW - 14),
      }));
      const h = Math.max(...cells.map((c) => c.label.length * 10.5 + c.value.length * 13.5)) + 7;
      this.ensure(h);
      cells.forEach((c, j) => {
        const x = M + j * colW;
        let y = this.y - 8;
        for (const line of c.label) { this.draw(line, x, y, 8, this.regular, SOFT); y -= 10.5; }
        y -= 2;
        for (const line of c.value) { this.draw(line, x, y, 10); y -= 13.5; }
      });
      this.y -= h;
    }
    return this;
  }

  /** Pregunta a la izquierda y respuesta a la derecha; debajo, su explicación. */
  answer(question: string, answer: string, strong: boolean, detail = ''): this {
    const lines = this.wrap(question, strong ? this.strong : this.regular, 9, WIDTH - 60);
    const more = detail ? this.wrap(detail, this.regular, 9, WIDTH - 74) : [];
    this.ensure(Math.min((lines.length + more.length) * 12.4 + 5, 200));
    this.draw(clean(answer), A4[0] - M - (strong ? this.strong : this.regular).widthOfTextAtSize(clean(answer), 9), this.y - 9, 9, strong ? this.strong : this.regular);
    for (const line of lines) { this.ensure(12.4); this.draw(line, M, this.y - 9, 9, strong ? this.strong : this.regular); this.y -= 12.4; }
    for (const line of more) { this.ensure(12.4); this.draw(line, M + 14, this.y - 9, 9); this.y -= 12.4; }
    this.y -= 3;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.4, color: LINE });
    this.y -= 2;
    return this;
  }

  /** Apartado de información: título, párrafos y listas. */
  section(title: string, body: string): this {
    this.ensure(44);
    if (title) this.text(title, { bold: true, size: 9.5, gap: 1 });
    for (const block of parseBody(body)) {
      if (block.type === 'p') this.text(block.text, { size: 8.8, gap: 3 });
      else {
        for (const item of block.items) {
          this.ensure(12.5);
          this.draw('•', M + 4, this.y - 8.8, 8.8);
          this.text(item, { size: 8.8, x: M + 15, width: WIDTH - 15, gap: 1 });
        }
        this.y -= 2;
      }
    }
    this.y -= 4;
    return this;
  }

  /** Casilla marcada o sin marcar con su texto. */
  check(ok: boolean, label: string, state: string): this {
    const size = 9;
    const lines = this.wrap(label, this.regular, size, WIDTH - 100);
    this.ensure(lines.length * 12.6 + 5);
    const y = this.y - 9.5;
    this.page.drawRectangle({ x: M, y, width: 9, height: 9, borderColor: ok ? INK : SOFT, borderWidth: 0.8 });
    if (ok) this.page.drawSvgPath('M 1.8 4.8 L 3.9 7 L 7.4 2.2', { x: M, y: y + 9, borderColor: INK, borderWidth: 1.3, borderLineCap: LineCapStyle.Round });
    this.draw(clean(state), A4[0] - M - this.regular.widthOfTextAtSize(clean(state), 8), this.y - 9, 8, this.regular, ok ? INK : SOFT);
    for (const line of lines) { this.draw(line, M + 18, this.y - 9, size); this.y -= 12.6; }
    this.y -= 5;
    return this;
  }

  /** Firmas sobre su línea, una al lado de otra. */
  signatures(list: Array<{ signature: Signature; name: string; note: string }>): this {
    const h = 104;
    const gap = 24;
    const colW = Math.min((WIDTH - gap * (list.length - 1)) / list.length, 260);
    const cells = list.map((s) => ({ ...s, text: [...this.wrap(s.name, this.strong, 9, colW).map((t) => ({ t, bold: true })), ...this.wrap(s.note, this.regular, 8, colW).map((t) => ({ t, bold: false }))] }));
    const textH = Math.max(...cells.map((c) => c.text.length)) * 11.5;
    this.ensure(h + textH);
    cells.forEach((c, i) => {
      const x = M + i * (colW + gap);
      const base = this.y - h + 14;
      this.trace(c.signature, x, base + 4, colW, h - 26);
      this.page.drawLine({ start: { x, y: base }, end: { x: x + colW, y: base }, thickness: 1.2, color: this.accent });
      c.text.forEach(({ t, bold }, k) => this.draw(t, x, base - 12 - k * 11.5, bold ? 9 : 8, bold ? this.strong : this.regular, bold ? INK : SOFT));
    });
    this.y -= h + textH;
    return this;
  }

  /** Dibuja el trazo ajustado al hueco, aunque se saliera del recuadro de la pantalla. */
  private trace(sig: Signature, x: number, y: number, w: number, h: number): void {
    const pts = sig.strokes.flat();
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
    const bw = Math.max(Math.max(...xs) - minX, 1);
    const bh = Math.max(Math.max(...ys) - minY, 1);
    const k = Math.min((w - 12) / bw, h / bh, 0.9);
    this.page.drawSvgPath(signaturePath(sig, k, -minX * k, -minY * k), {
      x: x + (w - bw * k) / 2, y: y + bh * k, borderColor: INK, borderWidth: 1.4, borderLineCap: LineCapStyle.Round,
    });
  }

  table(columns: string[], rows: string[][]): this {
    const weights = columns.map((c, i) => Math.max(this.strong.widthOfTextAtSize(clean(c), 8), ...rows.map((r) => this.regular.widthOfTextAtSize(clean(r[i] ?? ''), 9))) + 14);
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / total) * WIDTH);
    const line = (cells: string[], font: PDFFont, size: number, color: RGB): void => {
      const wrapped = cells.map((c, i) => this.wrap(c || '—', font, size, (widths[i] ?? 60) - 8));
      const h = Math.max(...wrapped.map((c) => c.length)) * (size * 1.36) + 5;
      this.ensure(h);
      let x = M;
      wrapped.forEach((c, i) => {
        c.forEach((t, k) => this.draw(t, x, this.y - size - k * size * 1.36, size, font, color));
        x += widths[i] ?? 60;
      });
      this.y -= h;
      this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.4, color: LINE });
      this.y -= 3;
    };
    line(columns, this.regular, 8, SOFT);
    for (const r of rows) line(r, this.regular, 9, INK);
    this.y -= 4;
    return this;
  }

  // ── Para rellenar a mano ────────────────────────────────────────────────

  private rule(x: number, y: number, width: number): void {
    this.page.drawLine({ start: { x, y }, end: { x: x + width, y }, thickness: 0.6, color: SOFT });
  }

  private box(x: number, y: number): void {
    this.page.drawRectangle({ x, y, width: 9, height: 9, borderColor: INK, borderWidth: 0.8 });
  }

  /** Huecos con su etiqueta encima. */
  blanks(labels: string[], cols = 2): this {
    const colW = WIDTH / cols;
    for (let i = 0; i < labels.length; i += cols) {
      const cells = labels.slice(i, i + cols).map((l) => this.wrap(l, this.regular, 8, colW - 14));
      const h = Math.max(...cells.map((c) => c.length)) * 10.5 + 25;
      this.ensure(h);
      cells.forEach((c, j) => {
        c.forEach((line, k) => this.draw(line, M + j * colW, this.y - 8 - k * 10.5, 8, this.regular, SOFT));
        this.rule(M + j * colW, this.y - h + 5, colW - 14);
      });
      this.y -= h;
    }
    return this;
  }

  /** Una pregunta con líneas para contestar. */
  lines(label: string, count: number): this {
    this.ensure(16 + count * 21);
    this.soft(label, { size: 8, gap: 0 });
    for (let i = 0; i < count; i++) {
      this.y -= 21;
      this.rule(M, this.y, WIDTH);
    }
    this.y -= 9;
    return this;
  }

  /** Pregunta a la izquierda y casillas a la derecha. */
  ask(question: string, options: string[]): this {
    const widths = options.map((o) => 14 + this.regular.widthOfTextAtSize(clean(o), 9) + 12);
    const total = widths.reduce((a, b) => a + b, 0);
    const lines = this.wrap(question, this.regular, 9, WIDTH - total - 10);
    this.ensure(lines.length * 12.4 + 6);
    let x = A4[0] - M - total + 12;
    options.forEach((o, i) => {
      this.box(x, this.y - 10);
      this.draw(clean(o), x + 14, this.y - 9, 9);
      x += widths[i] ?? 0;
    });
    for (const line of lines) { this.draw(line, M, this.y - 9, 9); this.y -= 12.4; }
    this.y -= 3;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.4, color: LINE });
    this.y -= 3;
    return this;
  }

  /** Casillas para elegir, una debajo de otra. */
  choose(label: string, options: string[]): this {
    this.ensure(14 + options.length * 14);
    this.soft(label, { size: 8, gap: 2 });
    for (const o of options) this.tick(o);
    this.y -= 4;
    return this;
  }

  /** Casilla vacía con su texto. */
  tick(label: string): this {
    const lines = this.wrap(label, this.regular, 9, WIDTH - 18);
    this.ensure(lines.length * 12.6 + 5);
    this.box(M, this.y - 10);
    for (const line of lines) { this.draw(line, M + 18, this.y - 9, 9); this.y -= 12.6; }
    this.y -= 4;
    return this;
  }

  /** Líneas para firmar, una al lado de otra, con lo que va debajo de cada una. */
  signHere(notes: string[]): this {
    const gap = 24;
    const colW = (WIDTH - gap * (notes.length - 1)) / notes.length;
    this.ensure(96);
    notes.forEach((note, i) => {
      const x = M + i * (colW + gap);
      this.page.drawLine({ start: { x, y: this.y - 74 }, end: { x: x + colW, y: this.y - 74 }, thickness: 1.2, color: this.accent });
      this.draw(clean(note), x, this.y - 86, 8, this.regular, SOFT);
    });
    this.y -= 96;
    return this;
  }

  /** Tabla con filas en blanco. */
  blankTable(columns: string[], rows: number): this {
    const w = WIDTH / columns.length;
    this.ensure(16 + rows * 22);
    columns.forEach((c, i) => this.draw(this.wrap(c, this.regular, 8, w - 8)[0] ?? '', M + i * w, this.y - 8, 8, this.regular, SOFT));
    this.y -= 12;
    for (let r = 0; r < rows; r++) {
      this.y -= 22;
      columns.forEach((_, i) => this.rule(M + i * w, this.y, w - 8));
    }
    this.y -= 12;
    return this;
  }

  /** Empieza página nueva, si la que hay no está vacía. */
  breakPage(): this {
    if (this.y < A4[1] - M) this.newPage();
    return this;
  }

  /** La marca de ANAX al pie de cada página: sus letras, en trazo, y «Firma». */
  private watermark(p: PDFPage): void {
    const k = 0.034;
    const w = 830 * k + 24;
    const at = { x: (A4[0] - w) / 2 - 48 * k, y: 13 + 327 * k, scale: k, borderWidth: 52, borderLineCap: LineCapStyle.Round };
    p.drawSvgPath('M 74 327 L 148 174 L 222 327 M 284 174 L 284 327 L 432 174 L 432 327 M 494 327 L 568 174 L 642 327 M 706 174 L 756 236 M 800 291 L 852 327', { ...at, borderColor: INK });
    p.drawSvgPath('M 706 327 L 852 174', { ...at, borderColor: BLUE });
    p.drawText('Firma', { x: (A4[0] - w) / 2 + 830 * k + 6, y: 12.4, size: 7, font: this.regular, color: SOFT });
  }

  async finish(left: string, pageOf: (n: number, total: number) => string): Promise<Buffer> {
    this.pages.forEach((p, i) => {
      const right = clean(pageOf(i + 1, this.pages.length));
      p.drawLine({ start: { x: M, y: 38 }, end: { x: A4[0] - M, y: 38 }, thickness: 0.4, color: LINE });
      p.drawText(clean(left).slice(0, 110), { x: M, y: 26, size: 7.5, font: this.regular, color: SOFT });
      p.drawText(right, { x: A4[0] - M - this.regular.widthOfTextAtSize(right, 7.5), y: 26, size: 7.5, font: this.regular, color: SOFT });
      this.watermark(p);
    });
    // Sin flujos de objetos: el sello de tiempo se añade después como actualización incremental (AF-36).
    return Buffer.from(await this.doc.save({ useObjectStreams: false }));
  }
}
