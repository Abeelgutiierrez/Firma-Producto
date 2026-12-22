# ANAX Firma

Consentimientos informados digitales para estudios de tatuaje, piercing y micropigmentación
(Catalunya, Decret 90/2008). El cliente escanea un QR, rellena el formulario en su móvil, firma con
el dedo y el estudio recibe el PDF firmado con sus evidencias.

> **Estado:** base del producto (AF-33), portada desde el mockup a TypeScript.
> Los datos se guardan en Postgres y la salud va cifrada, pero los PDFs todavía **sin cifrar**: no usar con datos reales
> hasta cerrar las fases 1 y 2 y el bloque legal (ver Confluence, «Documentación ANAX Firma»).

## Requisitos

- Node.js 22 o superior (el CI y la imagen Docker usan Node 24 LTS).

## Arrancar en local

```sh
npm install
cp .env.example .env      # deja DEMO_DATA=true para tener datos ficticios
npm run dev               # http://localhost:3000 · panel en /panel (demo: contraseña demo1234)
```

## Datos de demostración

`npm run seed` (o `npm run reset`) borra todos los datos y carga dos estudios ficticios, con clientes y
consentimientos firmados y fechas relativas a hoy (siempre hay cumpleaños próximos). Contraseña: `demo1234`.

Para no borrar nunca datos reales:

- solo se ejecuta con `DEMO_DATA=true`;
- se niega si la base tiene algún estudio que no sea de la demo;
- fuera del modo demo, la app no arranca si algún estudio tiene la contraseña de la demo.

Con `DEMO_DATA=true` y la base vacía, la app carga la demo sola al arrancar. Las pruebas de extremo a
extremo (`test/e2e/seed.test.ts`) usan estos mismos datos.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo, se recarga al guardar. |
| `npm run build` / `npm start` | Compila a `dist/` y arranca la versión compilada. |
| `npm run typecheck` | Comprobación de tipos (TypeScript estricto). |
| `npm run lint` | ESLint. |
| `npm test` | Pruebas unitarias y de extremo a extremo (`node:test`). |
| `npm run check` | Todo lo anterior, igual que el CI. |
| `npm run keys:new -- <id>` / `npm run keys:rotate` | Crear una clave de cifrado / volver a cifrar con la vigente. |
| `npm run seed` | Borra los datos y carga la demo ficticia (solo con `DEMO_DATA=true`). |

## Variables de entorno

Todas están en [`.env.example`](.env.example), sin valores reales. Los secretos solo viven en
`.env` (ignorado por Git) o en los secretos de Easypanel.

| Variable | Para qué |
| --- | --- |
| `PORT` | Puerto HTTP (3000). |
| `PUBLIC_URL` | Dirección pública que lleva el QR. Vacía: IP de la red local. |
| `DATABASE_URL` | Postgres. Vacía: Postgres embebido (PGlite) en `DATA_DIR/pglite`, solo para desarrollo y demo. Obligatoria en producción. |
| `DATA_KEYS` | Claves de cifrado de la salud y los PDFs ([docs/claves.md](docs/claves.md)). Obligatoria en producción. |
| `DATA_DIR` | Carpeta de datos (PDFs y, sin `DATABASE_URL`, la base embebida). En Docker, `/app/data`. |
| `DEMO_DATA` | `true` solo en local o en la demo: carga los datos ficticios y muestra las pistas. |
| `RESEND_API_KEY`, `RESEND_FROM` | Envío real de correos. Vacías: correos simulados. |

## Docker

```sh
docker build -t anax-firma .
docker run --rm -p 3000:3000 -v firma-data:/app/data anax-firma
```

La imagen no lleva secretos, corre con el usuario `node` (no root), guarda los datos en el volumen
`/app/data` y tiene comprobación de salud en `/health`. El despliegue en Easypanel es AF-28.

## Documentación

- [Arquitectura y decisiones](docs/arquitectura.md)
- [Esquema de la base de datos](docs/esquema.md)
- [Claves de cifrado y rotación](docs/claves.md)
- Estado de cada requisito: Confluence AF, «Documentación ANAX Firma».
- Mockup de referencia (no se toca): `consentimientos-digitales`.
