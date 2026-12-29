// Entrada de todas las peticiones: elige la ruta, comprueba origen, sesión y permisos, y trata los errores.
// Las rutas están en routes/public.ts y routes/panel.ts.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PdfIntegrityError } from './domain/consents.js';
import { can } from './domain/users.js';
import { csrfToken, CSRF_FIELD, sameOrigin, validCsrf } from './http/csrf.js';
import { HSTS, HttpError, clientIp, html, parseCookies, readForm, redirect, requestUrl, send } from './http/http.js';
import { errorInfo, safePath } from './ops/log.js';
import { callLang, makeKit } from './routes/kit.js';
import type { AppDeps, Call, Kit } from './routes/kit.js';
import { handleAnax } from './routes/anax.js';
import { PANEL_ROUTES } from './routes/panel.js';
import { csrfFailed, OPEN_ROUTES, PUBLIC_ROUTES } from './routes/public.js';
import type { PublicRoute } from './routes/public.js';
import { ConflictError } from './storage/store.js';
import * as pub from './views/public.js';

export type { AppDeps } from './routes/kit.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** Páginas públicas que admiten HEAD. Las copias y el panel no: dejan constancia de cada acceso. */
const HEAD_PATHS = /^\/(health|tema\.css|privacidad|aviso-legal|(static|marca)\/.+|s\/[\w-]+(\/(logo|privacidad|aviso-legal))?)?$/;

export function createApp(deps: AppDeps): Handler {
  const kit = makeKit(deps);
  const { config, store, sessions, profile } = kit;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = requestUrl(req);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    // HEAD responde como GET pero sin cuerpo (Node lo omite solo): lo usan los vigilantes externos.
    const method = req.method === 'HEAD' && HEAD_PATHS.test(path) ? 'GET' : req.method ?? 'GET';
    if (config.production) res.setHeader('Strict-Transport-Security', HSTS);
    const call: Call = { req, res, url, path, params: [], ip: clientIp(req, config.trustProxy) };
    const run = async (routes: PublicRoute[]): Promise<boolean> => {
      for (const [m, re, handler] of routes) {
        const found = m === method ? re.exec(path) : null;
        if (!found) continue;
        await handler(kit, { ...call, params: found.slice(1) });
        return true;
      }
      return false;
    };

    if (await run(OPEN_ROUTES)) return;
    // Ningún POST desde otra web (CSRF): ni el formulario público ni el panel.
    if (method === 'POST' && !sameOrigin(req)) return html(res, pub.notice(profile, 'Petición rechazada', 'Este formulario solo se puede enviar desde la propia web.'), 403);
    if (await run(PUBLIC_ROUTES)) return;
    if (path === '/panel' || path.startsWith('/panel/')) return handlePanel(kit, call, method);
    if (path === '/anax' || path.startsWith('/anax/')) return handleAnax(kit, call, method);
    return html(res, pub.notFound(profile, callLang(kit, call)), 404);
  }

  /** Todo lo del panel exige una sesión abierta de una cuenta activa. */
  async function handlePanel(k: Kit, call: Call, method: string): Promise<void> {
    const { req, res, path } = call;
    const sid = parseCookies(req).sid;
    const who = await sessions.userFor(sid);
    const user = who ? await store.userById(who.studioId, who.userId) : null;
    const studio = user?.active ? await store.studioById(user.studioId) : null;
    if (!sid || !user || !studio) return redirect(res, '/panel/login');
    // Con la contraseña provisional que le han dado, primero tiene que poner la suya.
    if (user.passwordUntil && !/^\/panel\/cuenta(\/|$)/.test(path)) return redirect(res, '/panel/cuenta');
    for (const [m, re, permission, handler] of PANEL_ROUTES) {
      const found = m === method ? re.exec(path) : null;
      if (!found) continue;
      if (permission && !can(user, permission)) return html(res, pub.notice(profile, 'No tienes acceso', 'Esto solo lo puede ver el dueño del estudio.', ['/panel', 'Ir al panel']), 403);
      // Todos los POST del panel llevan el token CSRF de la sesión.
      const form = method === 'POST' ? await readForm(req) : {};
      if (method === 'POST' && !validCsrf(sid, form[CSRF_FIELD])) return csrfFailed(k, res);
      const actor = { userId: user.id, name: user.name, ip: call.ip };
      try {
        await handler(k, { ...call, params: found.slice(1), studio, user, actor, csrf: csrfToken(sid), form });
      } catch (err) {
        // Dos personas con el mismo consentimiento abierto: gana la primera y la segunda lo ve como ha quedado.
        const at = /^\/panel\/consentimientos\/\w+/.exec(path)?.[0];
        if (!(err instanceof ConflictError) || !at || res.headersSent) throw err;
        redirect(res, `${at}?msg=conflicto`);
      }
      return;
    }
    return html(res, pub.notice(profile, 'No está aquí', 'Puede que la dirección esté mal.', ['/panel', 'Ir al panel']), 404);
  }

  return async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      // El detalle del error va al registro del servidor (sin datos personales); nunca a la respuesta.
      const status = err instanceof PdfIntegrityError ? 409 : err instanceof HttpError ? err.status : 500;
      const ctx = { method: req.method ?? 'GET', path: safePath((req.url ?? '/').split('?')[0] ?? '/'), status };
      const info = errorInfo(err);
      kit.log({ level: status >= 500 || status === 409 ? 'error' : 'warn', event: 'error_peticion', ...ctx, ...info });
      if (status >= 500 || status === 409) {
        void kit.alerts.alert(`peticion:${status}`, status === 409 ? 'Un documento no coincide con su huella' : 'Errores del servidor',
          `${ctx.method} ${ctx.path}, ${status}\n${info.error}: ${info.message}${info.stack ? `\n${info.stack}` : ''}`).catch(() => {});
      }
      if (res.headersSent) return void res.end();
      const [title, text] = status === 409
        ? ['Este documento se ha cambiado', 'No coincide con la huella que se guardó al crearlo, así que no se entrega. Avisa al estudio o, si trabajas en él, a ANAX.']
        : status >= 500 ? ['Algo ha fallado', 'Ya ha quedado anotado. Vuelve a intentarlo en un momento.']
          : ['No se ha podido leer la petición', 'Vuelve atrás, recarga la página y repítelo.'];
      send(res, status, pub.notice(profile, title, text));
    }
  };
}
