// Almacén de copias compatible con S3 (AF-30): lo justo para subir, bajar, listar y borrar, firmado con AWS Signature V4.
// Vale cualquier proveedor con esa interfaz. Tiene que guardar los datos en la Unión Europea (docs/copias.md).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream/promises';
import type { RemoteStore } from './backup.js';

export interface S3Config {
  /** Dirección del servicio, sin el nombre del contenedor: https://s3.region.proveedor.example */
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

const sha256 = (data: string | Buffer): string => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string): Buffer => crypto.createHmac('sha256', key).update(data).digest();
const EMPTY = sha256('');

/** Cabeceras de una petición con su firma. `payload` es la huella SHA-256 del cuerpo: el servidor comprueba que llega igual. */
export function signRequest(cfg: Pick<S3Config, 'region' | 'accessKey' | 'secretKey'>, method: string, url: URL, payload: string, at: Date, extra: Record<string, string> = {}): Record<string, string> {
  const stamp = at.toISOString().replace(/[-:]|\.\d+/g, '');
  const day = stamp.slice(0, 8);
  const headers: Record<string, string> = { ...extra, host: url.host, 'x-amz-content-sha256': payload, 'x-amz-date': stamp };
  const names = Object.keys(headers).sort();
  const query = [...url.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&');
  const canonical = [method, url.pathname, query, ...names.map((n) => `${n}:${headers[n]}`), '', names.join(';'), payload].join('\n');
  const scope = `${day}/${cfg.region}/s3/aws4_request`;
  const key = [day, cfg.region, 's3', 'aws4_request'].reduce<string | Buffer>((k, part) => hmac(k, part), `AWS4${cfg.secretKey}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n')).toString('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}` };
}

async function hashFile(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export class S3Store implements RemoteStore {
  private readonly base: string;

  constructor(private readonly cfg: S3Config, private readonly timeoutMs = 60000) {
    this.base = `${cfg.endpoint.replace(/\/+$/, '')}/${cfg.bucket}`;
  }

  async put(name: string, file: string): Promise<void> {
    await this.call('PUT', `/${name}`, { file, payload: await hashFile(file) });
  }

  async get(name: string, file: string): Promise<void> {
    await this.call('GET', `/${name}`, { into: file });
  }

  async remove(name: string): Promise<void> {
    await this.call('DELETE', `/${name}`);
  }

  async list(): Promise<string[]> {
    const names: string[] = [];
    for (let next = ''; ;) {
      const xml = await this.call('GET', `/?list-type=2&prefix=firma-${next && `&continuation-token=${encodeURIComponent(next)}`}`);
      names.push(...[...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1] ?? ''));
      next = /<NextContinuationToken>([^<]+)</.exec(xml)?.[1] ?? '';
      if (!next) return names.sort();
    }
  }

  private async call(method: string, path: string, o: { file?: string; into?: string; payload?: string } = {}): Promise<string> {
    const url = new URL(this.base + path);
    const headers = signRequest(this.cfg, method, url, o.payload ?? EMPTY, new Date());
    if (o.file) headers['content-length'] = String((await fs.promises.stat(o.file)).size);
    return new Promise<string>((resolve, reject) => {
      const request = (url.protocol === 'http:' ? http : https).request(url, { method, headers, timeout: this.timeoutMs }, (res) => {
        const ok = (res.statusCode ?? 500) < 300;
        if (ok && o.into) return void pipeline(res, fs.createWriteStream(o.into, { flags: 'wx', mode: 0o600 })).then(() => resolve(''), reject);
        let text = '';
        res.setEncoding('utf8').on('data', (d: string) => { text += d; }).on('error', reject).on('end', () => {
          if (ok) resolve(text);
          else reject(new Error(`El almacén de copias ha respondido ${res.statusCode} (${/<Code>([^<]+)</.exec(text)?.[1] ?? 'sin detalle'}) a ${method}.`));
        });
      });
      request.on('timeout', () => request.destroy(new Error('El almacén de copias no responde.')));
      request.on('error', reject);
      if (o.file) pipeline(fs.createReadStream(o.file), request).catch(reject);
      else request.end();
    });
  }
}
