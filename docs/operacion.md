# Operación: vigilancia, registro y avisos (AF-31)

## 1. Vigilancia externa de `/health`

`GET /health` responde `200 {"ok":true}` si la app y la base contestan, y `503 {"ok":false,"error":"base de datos"}`
si la base no. No da ningún otro dato.

- **Dentro del contenedor:** el `HEALTHCHECK` del Dockerfile la consulta cada 30 s. Easypanel reinicia el
  contenedor si falla 3 veces seguidas.
- **Desde fuera (lo monta Alejandro):** un servicio gratuito como UptimeRobot o Better Stack que consulte
  `https://<dominio>/health` cada 5 minutos y avise si deja de dar 200. El aviso va al mismo destinatario
  que los de la app (punto 3). Es lo único que avisa si se cae el servidor entero.

## 2. Registro del servidor

Una línea JSON por evento, en la salida estándar (`info`) y en la de errores (`warn`, `error`). Easypanel
guarda las dos en «Logs». Ejemplo:

```json
{"ts":"2027-01-10T09:00:00.000Z","level":"error","event":"error_peticion","method":"GET","path":"/copia/:token","status":500,"error":"Error","message":"…","stack":"…"}
```

**Sin datos personales ni de salud.** Solo se registran identificadores internos (`st_…`, `cl_…`, `co_…`,
`em_…`). Las rutas van sin tokens ni consulta (`safePath`). Los mensajes de error se depuran (`scrub`): se
quitan correos, DNI/NIE, teléfonos y tokens. La prueba `test/e2e/monitoring.test.ts` recorre los flujos con
datos ficticios y falla si alguno aparece en el registro o en los avisos.

Eventos principales: `consentimiento_firmado`, `copia_no_enviada`, `recuperacion_fallida`, `error_peticion`,
`health_sin_base`, `conexion_bd_perdida`, `revision_cumpleanos`, `revision_cumpleanos_fallida`, `aviso`, `aviso_no_enviado`,
`promesa_sin_capturar`.

## 3. Avisos

Destinatario por variables de entorno. Hay que decidir quién recibe los avisos (Abel, Alejandro o los dos):

| Variable | Qué es |
| --- | --- |
| `ALERT_EMAIL` | Correo que recibe los avisos (sale por Brevo, AF-12). |
| `ALERT_WEBHOOK_URL` | Webhook (secreto de Easypanel): Slack, Discord, Google Chat o ntfy (`https://ntfy.sh/<tema-secreto>`, con app de móvil gratuita). |
| `APP_ENV` | Nombre del entorno en el asunto (por defecto `producción`). |

Cuándo se avisa (cada tipo, como mucho una vez por hora y por instancia):

- **Errores del servidor:** respuestas 500, y 409 si un PDF no coincide con su huella (`peticion:500`, `peticion:409`).
- **Fallos de envío de correo**, por tipo: `correo:copia`, `correo:cumpleaños`, `correo:recuperacion`, `correo:invitacion`.
- **Revisión de cumpleaños fallida entera** (`cumpleaños:fallida`). Los envíos fallidos sueltos avisan por `correo:cumpleaños`.
- **Errores sin capturar** del proceso (`proceso:promesa`).
- **Copias de seguridad (AF-30):** el script de copia avisa con
  `node dist/scripts/alerta.js enviar --clave copia-seguridad --titulo "Copia de seguridad fallida" --detalle "…"`.

**Probar el destinatario** (criterio de AF-31): `npm run alerta -- prueba` (o `node dist/scripts/alerta.js prueba`
en el contenedor). Sale con error si no hay destinatario o si el envío falla.
