# Operación: vigilancia, registro y avisos (AF-31)

## Qué hacer y cada cuánto

| Cuándo | Qué | Quién |
| --- | --- | --- |
| Cada semana | Abrir `/anax` y mirar el [resumen](#el-resumen-de-anax) | ANAX |
| Al llegar un aviso | Mirarlo el mismo día ([tabla](#avisos)) | Quien los reciba |
| Cada mes | `npm run sello -- estado` y `npm run copia -- listar`: ¿todo sellado?, ¿hay copia de hoy aquí y fuera? | ANAX |
| Cada mes | Aplicar las actualizaciones de seguridad del servidor y de Postgres 16 | ANAX |
| Cada trimestre | Restaurar una copia en una base aparte y anotarlo ([copias.md](copias.md#comprobar-que-funciona)) | ANAX |
| Cada trimestre | Revisar quién tiene cuenta en el panel y quitar a quien ya no esté | Dueño del estudio |
| Cada año | Cambiar `DATA_KEYS` y `BACKUP_KEYS` ([claves.md](claves.md)) | ANAX |
| Cada año, y si cambia algo | Repasar los textos, los plazos y la [evaluación de impacto](legal/evaluacion-impacto.md) | Estudio y asesor |
| Si pasa algo con los datos | [Protocolo de brechas](legal/brechas.md): hay 72 horas | Estudio y ANAX |

## El resumen de ANAX

`/anax` dice qué falla, qué queda por revisar y cómo va cada negocio. Solo tiene recuentos y fechas: **ningún dato de los clientes de nadie**.

- **Falla:** un correo que no salió en los últimos 7 días y no se ha reenviado, una copia o una limpieza que no se hace, firmas sin sello tras 4 intentos, o errores del servidor en las últimas 24 horas.
- **Revisar:** contrato, ajustes o textos sin completar, una contraseña provisional sin usar, 14 días sin firmas, firmas con más de 3 días sin comprobar, o un servicio sin conectar.

Los errores del servidor se anotan en `incidents` aunque nadie reciba avisos: tipo, día y veces, durante 90 días. El motivo está en el registro. **Si se cae el servidor entero, el resumen tampoco se abre:** para eso está la vigilancia desde fuera.

## Vigilancia desde fuera

`GET /health` responde `200 {"ok":true}` si la app y la base contestan, y `503` si la base no. No da ningún otro dato.

- **Dentro del contenedor:** Docker la consulta cada 30 segundos y marca el contenedor como enfermo si falla 3 veces seguidas.
- **Desde fuera:** un servicio como UptimeRobot o Better Stack que consulte `https://<dominio>/health` cada 5 minutos y avise si deja de dar 200. **Es lo único que avisa si se cae el servidor entero.**

## Registro del servidor

Una línea JSON por suceso; Easypanel las guarda en «Logs». Por ejemplo:

```json
{"ts":"2027-01-10T09:00:00.000Z","level":"error","event":"error_peticion","method":"GET","path":"/copia/:token","status":500,"error":"Error","message":"…","stack":"…"}
```

**Sin datos personales ni de salud.** Solo identificadores internos (`st_…`, `cl_…`, `cs_…`, `em_…`). Las rutas van sin tokens, y de los errores se quitan correos, documentos, teléfonos y tokens. Lo comprueba una prueba que recorre toda la app
con datos ficticios (`test/e2e/monitoring.test.ts`).

| Suceso | Qué ha pasado |
| --- | --- |
| `consentimiento_firmado`, `consentimiento_repetido` | Una firma nueva, o el mismo envío otra vez por un corte (no se duplica) |
| `cliente_bloqueado`, `cliente_suprimido` | Se ha atendido a quien pidió que se borraran sus datos. Hacen falta si hay que restaurar una copia antigua |
| `copia_hecha`, `conservacion`, `revision_cumpleanos` | Una tarea ha terminado y ha hecho algo |
| `sello_fallido` | Un intento de sellar ha fallado. Se repite solo |
| `documentos_no_enviados`, `recuperacion_fallida` | Un correo no ha salido |
| `copia_fallida`, `conservacion_fallida`, `revision_cumpleanos_fallida`, `limpieza_fallida`, `cola_sellos` | Una tarea ha fallado entera. Se repite sola |
| `error_peticion` | Una petición ha acabado en error 500 o 409 |
| `health_sin_base`, `conexion_bd_perdida` | La base no responde. La app se reconecta sola |
| `promesa_sin_capturar` | Un fallo no previsto en el programa |
| `aviso`, `aviso_no_enviado` | Se ha mandado un aviso, o no se ha podido |

## Avisos

| Variable | Qué es |
| --- | --- |
| `ALERT_EMAIL` | Correo que los recibe. Sale por el correo configurado ([correos.md](correos.md)) |
| `ALERT_WEBHOOK_URL` | Slack, Discord, Google Chat o ntfy (`https://ntfy.sh/<tema-secreto>`, con app de móvil gratuita). Es un secreto |
| `APP_ENV` | Nombre del entorno en el asunto. Por defecto, `producción` |

Conviene poner **los dos**: si lo que falla es el correo, el aviso por correo no llega. Cada tipo de aviso sale como mucho una vez por hora.

| Aviso | Qué hacer |
| --- | --- |
| `copia:fallida` | El motivo va en el mensaje. Casi siempre es el almacén: clave, permisos o espacio. Se repite cada hora. Si dura un día, hazlo a mano: `npm run copia -- crear` |
| `sello` | La autoridad no responde o no acepta. Las firmas son válidas igual. `npm run sello -- probar` dice qué pasa |
| `correo:copia`, `correo:justificante`, `correo:cumpleaños`, `correo:recuperacion`, `correo:invitacion` | El servidor de correo ha rechazado un envío. El motivo está en «Correos». Los documentos se pueden reenviar desde el consentimiento |
| `peticion:500` | Alguien ha visto una página de error. Busca `error_peticion` en el registro |
| `peticion:409` | **Un documento no coincide con su huella.** Es grave: abre el consentimiento, pulsa «Comprobar que no se ha cambiado» y no toques nada. Compáralo con una copia de seguridad |
| `conservación:fallida`, `cumpleaños:fallida` | Se repiten solas. Si insisten, mira `job_runs` |
| `proceso:promesa` | Fallo del programa: pásale el registro a quien lo mantiene |

**Probarlo** al ponerlo en marcha: `npm run alerta -- prueba` (en Docker, `node dist/scripts/alerta.js prueba`). Falla si no hay destinatario o si no sale.
