# Despliegue en Easypanel (AF-28)

La app se despliega con el `Dockerfile` del repositorio. Necesita dos servicios en el mismo proyecto de
Easypanel: la **base de datos** (Postgres) y la **app**. Las migraciones se aplican solas al arrancar.

> **No uses datos reales** hasta cerrar el bloque legal, las copias de seguridad (AF-30) y lo pendiente en Confluence.
> Demo y producción van en proyectos distintos, cada uno con su base y su `DATA_KEYS`.

## 1. Base de datos

En el proyecto: **+ Service → Postgres**.

- Nombre: `db`. Imagen: `postgres:16-alpine` (la versión que prueba el CI).
- No abras el puerto al exterior: la app llega por la red interna.
- Copia la **URL de conexión interna** que muestra Easypanel. Tiene esta forma:
  `postgres://postgres:<contraseña>@<proyecto>_db:5432/<base>?sslmode=disable`.
  Si pones una contraseña propia con símbolos (`@`, `/`, `#`, `:`…), codifícala para URL o usa solo letras y números.

## 2. Clave de cifrado

En tu ordenador, no en el servidor:

```sh
npm run keys:new -- k20270101
```

Sin Node sirve `echo "k20270101:$(openssl rand -base64 32)"`. Guarda la línea en el gestor de contraseñas
**antes** de desplegar: sin ella los datos de salud y los PDFs no se pueden recuperar ([claves.md](claves.md)).

## 3. App

**+ Service → App**, nombre `firma`.

1. **Source → GitHub:** este repositorio, rama `main`, ruta `/`. Si es privado, Easypanel necesita antes un token
   de GitHub con acceso de lectura al repositorio (en los ajustes de Easypanel).
2. **Build → Dockerfile**, archivo `Dockerfile`.
3. **Environment:**

   ```
   DATABASE_URL=<URL interna del paso 1>
   DATA_KEYS=<línea del paso 2>
   PUBLIC_URL=https://<tu dominio>
   DEMO_DATA=false
   ```

   `PUBLIC_URL` va con `https://` y sin barra final: es lo que llevan el QR impreso y los enlaces de los correos.
   No definas `NODE_ENV`, `PORT` ni `DATA_DIR`: ya vienen en la imagen.

   Opcionales: `BREVO_API_KEY`, `MAIL_FROM` y `MAIL_FROM_NAME` (sin ellas ningún correo sale de verdad,
   [correos.md](correos.md)); `ALERT_EMAIL` y `ALERT_WEBHOOK_URL` ([operacion.md](operacion.md)); `RETENTION`
   ([conservacion.md](conservacion.md)); `APP_ENV`.
4. **Domains:** el dominio (o el que da Easypanel) hacia el puerto **3000**, con HTTPS activado. Sin HTTPS no se puede
   entrar al panel: la cookie de sesión es `Secure`.
5. **Deploy.**

No hace falta ningún volumen en la app: todo está en Postgres.

## 4. Comprobar

- `https://<dominio>/health` responde `{"ok":true}`.
- En los registros aparecen «Migraciones aplicadas» y la dirección pública correcta, sin el aviso «Falta PUBLIC_URL».
- Desde la consola del servicio: `node dist/scripts/estudios.js lista` y, si hay avisos configurados,
  `node dist/scripts/alerta.js prueba`.
- Alta de un estudio ([estudios.md](estudios.md)) y flujo completo con datos ficticios: formulario → firma → panel →
  PDF → verificar integridad.

## Entorno de demo

Igual que arriba, en **otro proyecto**, con su propio Postgres y su propia `DATA_KEYS`, y además:

```
DEMO_DATA=true
DEMO_PASSWORD=<mínimo 10 caracteres>
APP_ENV=demo
```

Al arrancar con la base vacía carga los estudios ficticios. Sin `DEMO_PASSWORD`, la contraseña es aleatoria y sale una vez
en los registros. La demo muestra en la pantalla de acceso los correos de las cuentas: no reutilices esa contraseña.

La demo también arranca sin `DATABASE_URL`, pero en Easypanel no conviene: los datos y la clave quedarían en el
contenedor y se perderían en cada despliegue.

## Actualizar y volver atrás

- **Actualizar:** fusiona en `main` con el CI en verde y pulsa **Deploy**. Haz antes una copia de la base si la
  versión trae migraciones nuevas (`migrations/`).
- **Volver atrás:** despliega el commit anterior. Las migraciones no se deshacen: si la versión nueva traía alguna,
  revisa antes que la anterior funciona con ella, o restaura la copia.
- **Réplicas:** deja una sola. Las migraciones no están pensadas para que arranquen varias a la vez.

## Copias de seguridad

Es AF-30 y hay que cerrarlo antes de usar datos reales: copia automática diaria de Postgres a un almacenamiento
externo, con una restauración probada. La copia no sirve sin `DATA_KEYS`, que se guarda en otro sitio.

## Si algo falla

| Síntoma | Causa probable |
| --- | --- |
| «Falta DATABASE_URL» o falta de `DATA_KEYS` en los registros | Variables sin guardar, o guardadas sin volver a desplegar. |
| `ENOTFOUND` o `ECONNREFUSED` al arrancar | Host interno mal escrito, base en otro proyecto o todavía arrancando (el servicio se reintenta solo). |
| `password authentication failed` | La contraseña cambió tras crear la base, o lleva símbolos sin codificar. |
| 502 o «Service is not reachable» | El dominio no apunta al puerto 3000, o la app no ha arrancado: mira los registros. |
| El acceso vuelve siempre a la pantalla de entrada | Se está entrando por `http://` en vez de `https://`. |
| Todos los clientes comparten la misma IP | Hay otro proxy delante (p. ej. Cloudflare con proxy): la app toma la IP que añade el último. Usa el DNS sin proxy. |
| «Hay estudios de la demo fuera del modo demo» | `DATABASE_URL` apunta a la base de la demo. |
