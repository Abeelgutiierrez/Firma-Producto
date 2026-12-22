// Almacenamiento de los PDF firmados. AF-10 añade la versión cifrada.
import fs from 'node:fs';
import path from 'node:path';
import type { PdfStorage } from './store.js';

/** PDFs en una carpeta del disco, sin cifrar (como el mockup; AF-10 lo cambia). */
export class FilePdfStorage implements PdfStorage {
  constructor(private readonly dir: string) {}

  private file(name: string): string {
    // Solo nombres generados por la app: nada de rutas.
    if (!/^[\w.-]+$/.test(name)) throw new Error('Nombre de PDF no válido');
    return path.join(this.dir, name);
  }

  async put(name: string, bytes: Uint8Array): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(name), bytes);
  }

  async get(name: string): Promise<Buffer | null> {
    if (!name) return null;
    const file = this.file(name);
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  }

  async clear(): Promise<void> {
    if (!fs.existsSync(this.dir)) return;
    for (const f of fs.readdirSync(this.dir)) if (f.endsWith('.pdf')) fs.rmSync(path.join(this.dir, f));
  }
}

/** PDFs en memoria, para las pruebas. */
export class MemoryPdfStorage implements PdfStorage {
  readonly files = new Map<string, Buffer>();
  async put(name: string, bytes: Uint8Array): Promise<void> { this.files.set(name, Buffer.from(bytes)); }
  async get(name: string): Promise<Buffer | null> { return this.files.get(name) ?? null; }
  async clear(): Promise<void> { this.files.clear(); }
}
