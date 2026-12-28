// Servidor real en un puerto libre para las pruebas de extremo a extremo. Solo datos ficticios.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createApp } from '../src/app.js';
import type { AppDeps } from '../src/app.js';
import { readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import type { Role, Studio } from '../src/domain/types.js';
import { SimulatedMailer } from '../src/domain/mailer.js';
import { RateLimiter } from '../src/http/rate-limit.js';
import { DbSessions } from '../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testUser } from './helpers.js';

export interface TestApp {
  base: string;
  deps: Awaited<ReturnType<typeof testDeps>>;
  port: number;
  /** Petición con la sesión abierta (si hay) y sin seguir redirecciones. */
  req: (p: string, init?: RequestInit) => Promise<Response>;
  text: (p: string) => Promise<string>;
  /** Formulario del panel con su token CSRF. `campo[]` admite listas. */
  post: (p: string, data?: Record<string, string | string[]>) => Promise<Response>;
  /** Envío del formulario público (JSON). */
  sign: (slug: string, body: unknown) => Promise<Response>;
  /** Crea la cuenta si no existe y entra con ella. */
  login: (studio: Studio, role?: Role) => Promise<string>;
  logout: () => void;
  /** Espera las tareas en segundo plano (envío de copias, sellos). */
  idle: () => Promise<void>;
  close: () => Promise<void>;
}

export async function startApp(over: Partial<AppDeps> & { config?: Partial<Config> } = {}): Promise<TestApp> {
  const deps = await testDeps();
  const { config: configOver, ...rest } = over;
  const config: Config = { ...readConfig({}), publicUrl: 'https://firma.example', publicDir: path.resolve('public'), ...configOver };
  const tasks: Array<Promise<unknown>> = [];
  const handler = createApp({
    ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db),
    log: () => {}, background: (t) => { tasks.push(t); }, ...rest, config,
  });
  const server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  let cookie = '';
  const req = (p: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set('Cookie', cookie);
    return fetch(base + p, { redirect: 'manual', ...init, headers });
  };
  const app: TestApp = {
    base, port, deps, req,
    text: async (p) => (await req(p)).text(),
    post: (p, data = {}) => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(data)) for (const x of [v].flat()) params.append(k, x);
      return req(p, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: csrfBody(cookie, params.toString()) });
    },
    sign: (slug, body) => req(`/api/s/${slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Navegador de prueba' }, body: JSON.stringify(body) }),
    login: async (studio, role = 'dueño') => {
      const user = testUser(studio, role);
      if (!(await deps.store.userByEmail(user.email))) await deps.store.saveUser(user);
      cookie = '';
      const res = await req('/panel/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: user.email, password: TEST_PASSWORD }).toString() });
      cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      return cookie;
    },
    logout: () => { cookie = ''; },
    idle: async () => { while (tasks.length) await tasks.shift(); },
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
  return app;
}
