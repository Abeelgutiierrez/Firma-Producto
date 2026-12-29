# Esquema de la base de datos (AF-6)

Postgres 15 o superior. El esquema se crea con las migraciones de `migrations/`, que se aplican solas al arrancar, en orden y una sola vez (tabla `schema_migrations`). **Una migración fusionada no se edita nunca**: cada
cambio va en una nueva. Si arrancan dos instancias a la vez, una espera a la otra.

En desarrollo y en las pruebas se usa PGlite (Postgres en WebAssembly) con las mismas migraciones. El CI repite todas las pruebas contra un Postgres real.

## Tablas

### El estudio y su equipo

| Tabla | Qué guarda | Clave |
| --- | --- | --- |
| `studios` | Marca, datos legales (`legal_name`, `cif`, `authorization_no`, dirección), servicios activos, equipo y qué hace cada uno (`artist_services`; quien no aparece los hace todos), promociones de cumpleaños, estado y contrato de encargado | `id`; `slug` único |
| `studio_users` | Quién entra al panel, con su rol | `id`; correo único en todo el sistema |
| `sessions` | Sesiones abiertas. Solo el SHA-256 del identificador | `id_hash` |
| `anax_users`, `anax_sessions` | Equipo de ANAX que entra en `/anax`, y sus sesiones. No son de ningún estudio | `id`; `id_hash` |
| `anax_log` | Qué ha hecho ANAX con cada estudio: `alta`, `acceso`, `contrato` | `id` |
| `incidents` | Fallos del programa que enseña el resumen de `/anax`: tipo, día y veces. Sin detalle ni datos de nadie | `(day, key)` |
| `password_resets` | Enlaces para crear o recuperar la contraseña. Solo el SHA-256 del token | `token_hash` |

### Las personas y lo que firman

| Tabla | Qué guarda | Clave |
| --- | --- | --- |
| `clients` | Ficha de cada persona, una por documento y estudio. `verified_at`: cuándo se vio su documento. `blocked_at`: cuándo pidió que se borraran sus datos. `marketing*`: promociones, desde cuándo y cómo | `id`; `(studio_id, dni)` único |
| `consents` | Lo que hace falta para listar y buscar: servicio, zona, firmante, fecha, estado, idioma, versión de los textos y huella (`sign_hash`) | `id` |
| `consent_records` | **Copia exacta de lo firmado**, cifrada (1.0 en adelante) | `consent_id` |
| `consent_events` | Hechos: firma, comprobación, sesiones, envíos, cambios. Datos cifrados y encadenados con `prev_mac` y `mac` | `(consent_id, seq)` |
| `consent_pdfs` | Documentos cifrados: `firmado`, `sellado` y `justificante`, con su huella | `name` |
| `work_sessions` | Cada sesión y sus correcciones (`version`). Productos y lotes en claro, para buscarlos; notas y parámetros, cifrados | `(consent_id, session, version)` |
| `consent_stamps` | Cola del sello de tiempo: estado, intentos, último error, autoridad | `consent_id` |
| `copy_links` | Enlaces personales a los documentos. Solo el SHA-256 del token y su caducidad | `token_hash` |
| `consent_health` | Cuestionario de salud, cifrado, de lo firmado **antes** de la 1.0 | `consent_id` |
| `consent_annexes` | Anexos de tintas anteriores a la 1.0. **Sin uso**: sus datos están en `work_sessions`. Se conserva hasta comprobar la migración en producción | `(consent_id, pdf_version)` |

### Correos y funcionamiento

| Tabla | Qué guarda | Clave |
| --- | --- | --- |
| `mails` | Cada correo con su estado, sin los enlaces personales | `id` |
| `birthday_sends` | Reserva de la felicitación por persona y año, para no repetirla | `(client_id, year)` |
| `access_log` | Quién ha visto o hecho qué (AF-22) | `id` |
| `job_runs` | Resultado de cada tarea periódica. Se guarda 90 días | `id` |
| `purge_log` | Constancia de los borrados por plazo, sin datos personales. Se guarda siempre | `id` |
| `rate_limits` | Contadores de intentos | `key` |

Borrar un estudio borra todo lo suyo (`ON DELETE CASCADE`), menos `purge_log`, que no lo nombra por clave ajena a propósito.

## Protecciones

- **Aislamiento.** Toda tabla con datos de un estudio tiene `studio_id NOT NULL` con índice; lo comprueba una prueba. Todas las consultas del panel filtran por él.
- **Lo firmado no cambia.** En `consents`, un disparador solo deja avanzar el estado.
- **Solo se añade.** En `consent_records`, `consent_events`, `work_sessions`, `consent_pdfs` y `access_log`, un disparador rechaza cambiar y borrar, también desde fuera de la app. Hay dos excepciones, y cada una hay que pedirla
  dentro de la transacción:

  | Ajuste | Quién lo usa | Qué permite |
  | --- | --- | --- |
  | `firma.purga_registro` | Borrado por plazo, por derecho de la persona o por baja del estudio | Borrar |
  | `firma.cambio_clave` | `npm run keys:rotate` | Cambiar solo las columnas cifradas y sus códigos |

- **Cada dato cifrado va atado a su fila.** Copiado a otra, no se puede descifrar ([claves.md](claves.md)).
- **Fechas.** Los instantes son `timestamptz` (UTC). Nacimiento, sesión, caducidad y validez de un cupón son `date`.
- **Búsquedas.** `firma_norm()` quita acentos y mayúsculas igual que `norm()` en el código, sin depender del idioma con el que se creó la base.

## Qué cambió en la 1.0 (migración 013)

| Antes | Ahora |
| --- | --- |
| Lo firmado, repartido en columnas; solo se guardaba su huella | Copia exacta en `consent_records` |
| Un PDF «vigente» que se rehacía con cada anexo | Documentos que no cambian: el firmado, el sellado y un justificante por sesión |
| Anexo de tintas | `work_sessions`, con versiones |
| Un enlace fijo por consentimiento (`public_token`) | Enlaces que caducan (`copy_links`) |
| Servicios fijos en la base | Los que diga el perfil del negocio |
| Todo el equipo hacía todos los servicios | Cada persona, los suyos (migración 014) |

Los consentimientos anteriores se conservan enteros, con `schema_version = 1`. Los que tenían productos anotados, y los *piercings*, quedan `terminado`; los demás, `listo`, para anotarlos. La app hace una copia de seguridad antes de aplicar la
migración si tiene `BACKUP_KEYS`.

## Correspondencia con `data/db.json` del mockup

Ningún dato del mockup se perdió al pasar a Postgres (criterio de AF-6). Dónde está hoy cada cosa:

| Mockup (`db.json`) | Postgres |
| --- | --- |
| `studios[]`: `id, slug, name, color, city, address, cif, phone, email, logo, services, artists, birthday, createdAt` | `studios`, mismo nombre |
| `studios[].salt`, `passwordHash` | `studio_users`, primer usuario (dueño) |
| `clients[]`: `id, studioId, firstName, lastName, dni, birthDate, email, phone, address, marketing, marketingAt, createdAt, updatedAt` | `clients`, mismo nombre |
| `consents[]`: `id, studioId, clientId, createdAt, service, zone, description, artist, ageAtSigning, checks, minor, signature, tutorSignature` | `consents`, mismo nombre |
| `consents[].evidence` | `consents.signed_at, ip, user_agent, consent_version, sign_hash` |
| `consents[].pdfVersion, pdfFile, pdfHash` | `consent_pdfs.version, name, sha256` |
| `consents[].health`, `healthNotes` | `consent_health.payload`, cifrado |
| `consents[].annex` | `work_sessions`, sesión 1 |
| `consents[].publicToken` | Ya no existe: lo sustituyen los enlaces que caducan |
| `outbox[]` | `mails` |

En los consentimientos de la 1.0, las columnas de detalle de `consents` (`description`, `minor`, `signature`, `ip`…) quedan vacías, y `checks` solo guarda las dos casillas voluntarias: lo demás está en la copia exacta, cifrado.

## Decisiones

- **El aislamiento lo aplica la app**, con pruebas. La seguridad por fila de Postgres (RLS) no aportaría protección real mientras la app use un solo usuario de base de datos.
- **Identificadores de texto** con prefijo (`st_`, `us_`, `cl_`, `cs_`, `em_`): en un registro se ve de qué son sin decir de quién.
- **Los PDF, en la base**, y no en ficheros: una sola cosa que copiar y restaurar, y se guardan en la misma transacción que la firma.
