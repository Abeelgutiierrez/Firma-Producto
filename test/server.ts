// Servidor real en un puerto libre para las pruebas de extremo a extremo. Solo datos ficticios.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createApp } from '../src/app.js';
import type { AppDeps } from '../src/app.js';
import { readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import type { Role, Studio, StudioUser } from '../src/domain/types.js';
import { RateLimiter } from '../src/http/rate-limit.js';
import { DbSessions } from '../src/http/sessions.js';
import { birthIn, csrfBody, TEST_PASSWORD, TEST_URL, testDeps, TestMailer, testStudio, testUser } from './helpers.js';
import type { Body, TestDeps } from './helpers.js';

export type FormData = Record<string, string | string[]>;

export interface TestApp {
  base: string;
  port: number;
  deps: TestDeps;
  mailer: TestMailer;
  /** Estudio ya guardado, con el que se hacen casi todas las pruebas. */
  studio: Studio;
  /** Petición con la sesión abierta (si hay) y sin seguir redirecciones. */
  req: (p: string, init?: RequestInit) => Promise<Response>;
  /** Página que tiene que abrirse bien. */
  text: (p: string) => Promise<string>;
  /** Formulario sin token CSRF, como los públicos. */
  form: (p: string, data?: FormData, headers?: Record<string, string>) => Promise<Response>;
  /** Formulario del panel con su token CSRF. `campo[]` admite listas. */
  post: (p: string, data?: FormData, headers?: Record<string, string>) => Promise<Response>;
  /** Envío del formulario público (JSON). */
  send: (slug: string, body: unknown, headers?: Record<string, string>) => Promise<Response>;
  /** Firma y devuelve el id del consentimiento y la dirección de la página de gracias. */
  sign: (body: Body, slug?: string) => Promise<{ id: string; thanks: string }>;
  /** Abre el enlace a los documentos como quien firmó: con su fecha de nacimiento (por defecto, la de `validBody`). */
  open: (link: string, birthDate?: string) => Promise<Opened>;
  /** Crea la cuenta si no existe y entra con ella. Devuelve la cookie. */
  login: (role?: Role, studio?: Studio) => Promise<string>;
  user: (role?: Role, studio?: Studio) => Promise<StudioUser>;
  /** Cambia de sesión: la cookie de otra persona, o '' para salir. */
  as: (cookie: string) => void;
  /** Espera las tareas en segundo plano (envío de copias, sellos). */
  idle: () => Promise<void>;
  close: () => Promise<void>;
}

export interface Opened {
  /** Cookie que deja verlos. */
  pass: string;
  /** La página de los documentos o, con su nombre, uno de ellos. */
  get: (name?: string) => Promise<Response>;
}

/** Fecha de nacimiento tal como la manda el formulario, en tres campos. */
export function birthForm(date: string): FormData {
  const [birthYear = '', birthMonth = '', birthDay = ''] = date.split('-');
  return { birthDay, birthMonth, birthYear };
}

export const passOf = (res: Response): string => /documentos=[^;]+/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '';

export const cookieOf = (res: Response): string => /sid=[^;]*/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '';

export interface AppOverrides extends Partial<Omit<AppDeps, 'config' | 'mailer'>> {
  config?: Partial<Config>;
  mailer?: TestMailer;
  studio?: Partial<Studio>;
}

export async function startApp(over: AppOverrides = {}): Promise<TestApp> {
  const deps = await testDeps();
  const { config: configOver, mailer = new TestMailer(), studio: studioOver, ...rest } = over;
  const config: Config = { ...readConfig({}), publicUrl: TEST_URL, publicDir: path.resolve('public'), brandDir: deps.brandDir, ...configOver };
  const studio = testStudio(studioOver);
  await deps.store.saveStudio(studio);
  const tasks: Array<Promise<unknown>> = [];
  const handler = createApp({
    ...deps, mailer, sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db),
    log: () => {}, background: (t) => { tasks.push(t); }, ...rest, config,
  });
  const server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  let cookie = '';
  const req = (p: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (cookie && !headers.has('Cookie')) headers.set('Cookie', cookie);
    return fetch(base + p, { redirect: 'manual', ...init, headers });
  };
  const params = (data: FormData): string => {
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries(data)) for (const x of [v].flat()) out.append(k, x);
    return out.toString();
  };
  const send = (p: string, body: string, headers: Record<string, string> = {}): Promise<Response> =>
    req(p, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body });
  const app: TestApp = {
    base, port, deps, mailer, studio, req,
    text: async (p) => {
      const res = await req(p);
      assert.equal(res.status, 200, p);
      return res.text();
    },
    form: (p, data = {}, headers) => send(p, params(data), headers),
    post: (p, data = {}, headers) => send(p, csrfBody(cookie, params(data)), headers),
    send: (slug, body, headers = {}) => req(`/api/s/${slug}/consents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Navegador de prueba', ...headers }, body: JSON.stringify(body),
    }),
    sign: async (body, slug = studio.slug) => {
      const res = await app.send(slug, body);
      const data = await res.json() as { redirect?: string };
      assert.equal(res.status, 201, JSON.stringify(data));
      const [last] = await deps.db.query<{ id: string }>('SELECT id FROM consents ORDER BY signed_at DESC, id LIMIT 1');
      assert.ok(last && data.redirect);
      return { id: last.id, thanks: data.redirect };
    },
    open: async (link, birthDate = birthIn(-40, 30)) => {
      const res = await app.form(link, birthForm(birthDate));
      assert.equal(res.status, 303, link);
      const pass = passOf(res);
      return { pass, get: (name) => req(name ? `${link}/${name}` : link, { headers: { Cookie: pass } }) };
    },
    user: async (role = 'dueño', of = studio) => {
      const user = testUser(of, role);
      const found = await deps.store.userByEmail(user.email);
      if (!found) await deps.store.saveUser(user);
      return found ?? user;
    },
    login: async (role = 'dueño', of = studio) => {
      const user = await app.user(role, of);
      cookie = '';
      const res = await app.form('/panel/login', { email: user.email, password: TEST_PASSWORD });
      assert.equal(res.status, 303, 'no ha entrado en el panel');
      cookie = cookieOf(res);
      return cookie;
    },
    as: (c) => { cookie = c; },
    idle: async () => { while (tasks.length) await tasks.shift(); },
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
  return app;
}
