// Implementación provisional del almacenamiento: todo en memoria y, si se indica un fichero,
// guardado en JSON (como el mockup). Sin cifrar: NO usar con datos reales (lo sustituye AF-8).
import fs from 'node:fs';
import path from 'node:path';
import type { Client, Consent, Mail, Studio } from '../domain/types.js';
import type { PdfStorage, Store } from './store.js';

interface State {
  studios: Studio[];
  clients: Client[];
  consents: Consent[];
  outbox: Mail[];
}

const empty = (): State => ({ studios: [], clients: [], consents: [], outbox: [] });
const copy = <T>(v: T): T => structuredClone(v);
const newestFirst = <T extends { createdAt: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

function upsert<T extends { id: string }>(list: T[], item: T): void {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) list.push(copy(item));
  else list[i] = copy(item);
}

export class JsonStore implements Store {
  private state: State;

  /** @param file Ruta del JSON. Sin ruta, los datos solo viven en memoria (pruebas). */
  constructor(private readonly file: string | null = null) {
    this.state = empty();
    if (file && fs.existsSync(file)) {
      this.state = Object.assign(empty(), JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<State>);
    }
  }

  private persist(): void {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const json = JSON.stringify(this.state, null, 2);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, json);
    try {
      fs.renameSync(tmp, this.file);
    } catch (_err) {
      // En Windows un antivirus puede bloquear el rename: escribimos directamente.
      fs.writeFileSync(this.file, json);
      fs.rmSync(tmp, { force: true });
    }
  }

  async listStudios(): Promise<Studio[]> { return copy(this.state.studios); }
  async studioBySlug(slug: string): Promise<Studio | null> { return copy(this.state.studios.find((s) => s.slug === slug) ?? null); }
  async studioById(id: string): Promise<Studio | null> { return copy(this.state.studios.find((s) => s.id === id) ?? null); }
  async saveStudio(studio: Studio): Promise<void> { upsert(this.state.studios, studio); this.persist(); }

  async clientById(studioId: string, id: string): Promise<Client | null> {
    return copy(this.state.clients.find((c) => c.id === id && c.studioId === studioId) ?? null);
  }
  async clientByDni(studioId: string, dni: string): Promise<Client | null> {
    return copy(this.state.clients.find((c) => c.dni === dni && c.studioId === studioId) ?? null);
  }
  async clientsOf(studioId: string): Promise<Client[]> {
    return copy(this.state.clients.filter((c) => c.studioId === studioId));
  }
  async saveClient(client: Client): Promise<void> { upsert(this.state.clients, client); this.persist(); }

  async consentById(id: string): Promise<Consent | null> { return copy(this.state.consents.find((c) => c.id === id) ?? null); }
  async consentsOf(studioId: string): Promise<Consent[]> {
    return copy(newestFirst(this.state.consents.filter((c) => c.studioId === studioId)));
  }
  async consentsOfClient(studioId: string, clientId: string): Promise<Consent[]> {
    return copy(newestFirst(this.state.consents.filter((c) => c.studioId === studioId && c.clientId === clientId)));
  }
  async saveConsent(consent: Consent): Promise<void> { upsert(this.state.consents, consent); this.persist(); }

  async mailById(studioId: string, id: string): Promise<Mail | null> {
    return copy(this.state.outbox.find((m) => m.id === id && m.studioId === studioId) ?? null);
  }
  async mailsOf(studioId: string): Promise<Mail[]> {
    return copy(newestFirst(this.state.outbox.filter((m) => m.studioId === studioId)));
  }
  async birthdayMailSent(clientId: string, year: number): Promise<boolean> {
    return this.state.outbox.some((m) => m.clientId === clientId && m.kind === 'cumpleaños' && !m.manual && m.year === year);
  }
  async saveMail(mail: Mail): Promise<void> { upsert(this.state.outbox, mail); this.persist(); }

  async reset(): Promise<void> { this.state = empty(); this.persist(); }
}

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
