# Esquema de la base de datos (AF-6)

La base de datos es Postgres 15 o superior. El esquema se crea con las migraciones de `migrations/`, que se
aplican en orden y una sola vez (tabla `schema_migrations`). **Una migración fusionada no se edita nunca**:
cada cambio va en una migración nueva.

En las pruebas y en el desarrollo local sin Postgres se usa PGlite (Postgres compilado a WebAssembly) con
las mismas migraciones. El CI pasa además todas las pruebas contra un Postgres real.

## Tablas

| Tabla | Qué guarda | Clave | Índices |
| --- | --- | --- | --- |
| `studios` | Estudios (clientes de ANAX), marca, ajustes de cumpleaños. Estado (`pendiente`, `activo`, `baja`) y aceptación del contrato de encargado (AF-32, migración 011). | `id` | `slug` único |
| `studio_users` | Personas que entran al panel, con rol `dueño` o `empleado` (AF-17). | `id` | `studio_id`; correo único en todo el sistema (migración 003) |
| `clients` | Clientes de cada estudio. El mismo DNI en dos estudios son dos clientes. `marketing_at` y `marketing_source` guardan la fecha y el origen del último cambio del permiso de promociones (AF-14, migración 009). | `id` | `studio_id`; `(studio_id, dni)` único |
| `consents` | Consentimientos firmados con sus evidencias y el PDF vigente. | `id` | `(studio_id, created_at)`, `(studio_id, client_id)` |
| `consent_health` | Cuestionario y notas de salud, aparte para cifrarlos (AF-9). | `consent_id` | `studio_id` |
| `consent_annexes` | Historial de anexos de tintas y lotes, uno por versión del PDF. | `(consent_id, pdf_version)` | `studio_id` |
| `consent_pdfs` | PDFs firmados, cifrados con AES-256-GCM (AF-10, migración 002). | `name` | `studio_id`, `consent_id` |
| `mails` | Correos enviados o simulados, con su estado (AF-12). `client_id` vacío en recuperación e invitaciones; `consent_id` en las copias (migraciones 006 y 007). | `id` | `(studio_id, created_at)`; `(client_id, year)` de cumpleaños automáticos; `consent_id` |
| `password_resets` | Enlaces de recuperación de contraseña (AF-19). Solo el SHA-256 del token; caducan en una hora y se usan una vez. | `token_hash` | `(studio_id, user_id)` |
| `copy_links` | Enlaces de copia del cliente (AF-16). Solo el SHA-256 del token y su caducidad. | `token_hash` | `(studio_id, consent_id)` |
| `birthday_sends` | Reserva de la felicitación automática por cliente y año (AF-15, migración 010). La clave primaria `(client_id, year)` impide enviarla dos veces aunque haya varias instancias. Guarda intentos, último error y cuándo reintentar. | `(client_id, year)` | `(studio_id, year)` |
| `job_runs` | Estado de cada ejecución de las tareas programadas: inicio, fin, enviados, errores (AF-15). No es de ningún estudio. Se guardan 90 días. | `id` | `(job, started_at)` |
| `purge_log` | Constancia de los borrados por plazo de conservación (AF-25, migración 012): fecha, estudio (`studio_ref`, sin clave ajena para sobrevivir al borrado del estudio), tipo, cuántos y plazos aplicados. Sin datos personales. Se guarda sin plazo. | `id` | `at` |
| `sessions` | Sesiones del panel (AF-18). Solo el SHA-256 del identificador. | `id_hash` | `studio_id`, `expires_at` |
| `access_log` | Registro de accesos a datos personales (AF-22). Solo se añaden filas: un disparador rechaza `UPDATE` y `DELETE` (migración 005). | `id` | `(studio_id, at)`, `(studio_id, target, at)` |

Todas las claves ajenas usan `ON DELETE CASCADE`: borrar un estudio borra todos sus datos (lo usará AF-25).

## Reglas

- **Aislamiento entre estudios.** Toda tabla con datos de un estudio tiene `studio_id NOT NULL` e indexado
  (lo comprueba una prueba automática). Todas las consultas del panel filtran por `studio_id`.
  La única consulta sin estudio es la del enlace público del cliente, que va protegida por `public_token`.
- **Lo firmado no cambia nunca.** Un disparador (`consents_signed_is_immutable`) rechaza cualquier cambio en
  los datos firmados y sus evidencias (`sign_hash`, `signed_at`, `ip`, firmas, respuestas, etc.), también desde
  fuera de la aplicación. Solo pueden cambiar `pdf_version`, `pdf_file` y `pdf_hash`, que avanzan con cada anexo.
- **Salud aparte.** Las respuestas y notas de salud viven en `consent_health.payload`, de modo que AF-9 las
  cifra sin tocar el resto. La huella (`sign_hash`) se calcula sobre los datos en claro.
- **Fechas.** Los instantes son `timestamptz` (UTC). La fecha de nacimiento y la de validez de un cupón son `date`.

## Correspondencia con `data/db.json` del mockup

Ningún dato del mockup se pierde.

| Mockup (`db.json`) | Postgres |
| --- | --- |
| `studios[].id, slug, name, color, city, address, cif, phone, email, logo` | `studios.` mismo nombre |
| `studios[].services`, `artists` | `studios.services`, `artists` (`text[]`) |
| `studios[].salt`, `passwordHash` | `studio_users.salt`, `password_hash` del primer usuario (dueño), migración 003 |
| `studios[].birthday` | `studios.birthday` (`jsonb`: `enabled, discount, validDays, subject, body`) |
| `studios[].createdAt` | `studios.created_at` |
| `clients[].id, studioId, firstName, lastName, dni, birthDate` | `clients.id, studio_id, first_name, last_name, dni, birth_date` |
| `clients[].email, phone, address, marketing, marketingAt` | `clients.email, phone, address, marketing, marketing_at` (y `marketing_source` desde AF-14) |
| `clients[].createdAt, updatedAt` | `clients.created_at, updated_at` |
| `consents[].id, studioId, clientId, createdAt` | `consents.id, studio_id, client_id, created_at` |
| `consents[].service, zone, description, artist, ageAtSigning` | `consents.service, zone, description, artist, age_at_signing` |
| `consents[].checks`, `minor` | `consents.checks`, `minor` (`jsonb`) |
| `consents[].signature`, `tutorSignature` | `consents.signature`, `tutor_signature` (`jsonb`, trazos vectoriales) |
| `consents[].publicToken` | `consents.public_token` |
| `consents[].evidence.signedAt, ip, userAgent, consentVersion, signHash` | `consents.signed_at, ip, user_agent, consent_version, sign_hash` |
| `consents[].pdfVersion, pdfFile, pdfHash` | `consents.pdf_version, pdf_file, pdf_hash` |
| `consents[].health`, `healthNotes` | `consent_health.payload` (`{"answers": …, "notes": …}`, cifrado con AF-9) |
| `consents[].annex` (`inks, needles, notes, applicator, updatedAt`) | `consent_annexes` (fila por versión; vigente = mayor `pdf_version`) |
| `outbox[].id, studioId, clientId, kind, manual, to, subject, html, code` | `mails.id, studio_id, client_id, kind, manual, recipient, subject, html, code` |
| `outbox[].validUntil, createdAt, year, status, error` | `mails.valid_until, created_at, year, status, error` |
| — (sesiones en memoria) | `sessions` (AF-18, ya en uso) |
| — | `studio_users` (AF-17), `access_log` (AF-22) |

## Decisiones

- **Aislamiento por estudio en la aplicación**, comprobado con pruebas automáticas. La seguridad a nivel de
  fila (RLS) de Postgres se deja para la fase 2, cuando existan las cuentas por persona (AF-17): exige fijar el
  estudio en cada transacción, y hasta entonces no aporta protección real porque la aplicación usa un único
  usuario de base de datos.
- **Identificadores de texto** con prefijo (`st_`, `cl_`, `cs_`, `em_`), como el mockup.
- **Historial de anexos** en una tabla aparte, en lugar de sobrescribir: cada PDF regenerado queda ligado a
  su anexo.
