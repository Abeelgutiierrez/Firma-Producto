// Cifrado de datos personales sensibles (AF-9, AF-10): AES-256-GCM, cifrado autenticado.
//
// Las claves viven FUERA de la base de datos y del repositorio, en la variable DATA_KEYS
// (secreto de Easypanel, con copia fuera de línea custodiada por Abel):
//   DATA_KEYS=k2:<32 bytes en base64>,k1:<32 bytes en base64>
// La primera es la vigente (cifra lo nuevo); las demás solo sirven para leer lo antiguo
// hasta que `npm run keys:rotate` lo vuelve a cifrar. Procedimiento: docs/claves.md.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const VERSION = 'v1';

export interface Key {
  id: string;
  key: Buffer;
}

export class KeyRing {
  readonly current: Key;
  private readonly byId: Map<string, Buffer>;

  constructor(keys: Key[]) {
    const [current] = keys;
    if (!current) throw new Error('Hace falta al menos una clave de cifrado (DATA_KEYS).');
    for (const k of keys) {
      if (!/^[A-Za-z0-9_-]{1,20}$/.test(k.id)) throw new Error(`Identificador de clave no válido: ${k.id}`);
      if (k.key.length !== 32) throw new Error(`La clave ${k.id} debe tener 32 bytes (256 bits).`);
    }
    this.current = current;
    this.byId = new Map(keys.map((k) => [k.id, k.key]));
  }

  /** Lee DATA_KEYS ("id:base64,id:base64") u otra variable con el mismo formato. */
  static parse(spec: string, variable = 'DATA_KEYS'): KeyRing {
    const keys = spec.split(',').map((s) => s.trim()).filter(Boolean).map((part) => {
      const i = part.indexOf(':');
      if (i < 1) throw new Error(`${variable} mal formada: se espera id:clave_en_base64`);
      return { id: part.slice(0, i), key: Buffer.from(part.slice(i + 1), 'base64') };
    });
    return new KeyRing(keys);
  }

  /** Clave nueva en el formato de DATA_KEYS. */
  static generate(id: string): string {
    return `${id}:${crypto.randomBytes(32).toString('base64')}`;
  }

  get ids(): string[] {
    return [...this.byId.keys()];
  }

  keyFor(id: string): Buffer | null {
    return this.byId.get(id) ?? null;
  }

  encrypt(plain: Buffer | string, aad = ''): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.current.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, this.current.id, iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join('.');
  }

  decrypt(stored: string, aad = ''): Buffer {
    const [version, keyId, iv, tag, ct] = stored.split('.');
    if (version !== VERSION || !keyId || !iv || !tag || ct === undefined) throw new Error('Dato cifrado con un formato desconocido.');
    const key = this.byId.get(keyId);
    if (!key) throw new Error(`Falta la clave "${keyId}" en DATA_KEYS para leer este dato.`);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]);
  }

  /**
   * Clave para firmar (HMAC) derivada con HKDF de la clave indicada (por defecto, la vigente), distinta para
   * cada uso. Así un enlace firmado no revela nada de la clave de cifrado. null si esa clave ya no está.
   */
  macKey(purpose: string, keyId = this.current.id): Buffer | null {
    const key = this.byId.get(keyId);
    if (!key) return null;
    return Buffer.from(crypto.hkdfSync('sha256', key, Buffer.alloc(0), `anax-firma:${purpose}`, 32));
  }

  /** Identificador de la clave con la que se cifró un dato. */
  static keyIdOf(stored: string): string | undefined {
    return stored.split('.')[1];
  }
}

/**
 * Claves para arrancar la app. En producción DATA_KEYS es obligatoria. En desarrollo y demo, si falta,
 * se genera una clave local en DATA_DIR/dev-key (nunca en el repositorio) y se avisa.
 */
export function loadKeyRing(opts: { dataKeys: string; production: boolean; demo: boolean; dataDir: string }): KeyRing {
  if (opts.dataKeys) return KeyRing.parse(opts.dataKeys);
  if (opts.production && !opts.demo) throw new Error('Falta DATA_KEYS: en producción los datos de salud y los PDFs van cifrados.');
  const file = path.join(opts.dataDir, 'dev-key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(opts.dataDir, { recursive: true });
    fs.writeFileSync(file, KeyRing.generate('dev'), { mode: 0o600 });
    console.log(`  Sin DATA_KEYS: clave de desarrollo creada en ${file} (no sirve para producción).`);
  }
  return KeyRing.parse(fs.readFileSync(file, 'utf8').trim());
}
