# Conservación y borrado de datos (AF-25)

El servidor borra solo lo que ha superado su plazo de conservación: al arrancar y cada 6 horas. **Los plazos
los fija el asesor (AF-23)**. Mientras no estén, `RETENTION` queda vacía y no se borra ningún dato personal.

## Qué se borra y desde cuándo cuenta

| Tipo (`RETENTION`) | Qué incluye | Cuenta desde | Plazo |
| --- | --- | --- | --- |
| `consentimientos` | El consentimiento con su PDF cifrado, el cuestionario y las notas de salud, el anexo de tintas y lotes, los enlaces de copia y los correos de copia. Van juntos porque el PDF firmado contiene la salud y el anexo. | La firma | Pendiente del asesor |
| `clientes` | La ficha del cliente que ya no tiene ningún consentimiento, con sus correos y felicitaciones. | Su última actualización (la última firma) | Pendiente del asesor |
| `correos` | Correos enviados o simulados (felicitaciones, copias, recuperación, invitaciones). | El envío | Pendiente del asesor |
| `accesos` | Registro de accesos a datos personales (AF-22). Es la única vía, junto con el borrado de un estudio, que el disparador permite. | Cada entrada | Pendiente del asesor |
| (siempre) | Sesiones, enlaces de recuperación y de copia caducados, y PDFs huérfanos de firmas fallidas (más de un día). | Su caducidad | Sin datos personales útiles: se borran siempre |

Los estados de las tareas (`job_runs`) se guardan 90 días.

La constancia de los borrados (`purge_log`) se guarda sin plazo, porque es la prueba de que se cumple la
política. Lleva fecha, estudio, tipo de dato, cuántos registros y los plazos aplicados: ningún dato personal
ni identificador de cliente.

**Copias de seguridad (AF-30):** deben caducar en un plazo que no alargue la conservación más de lo que diga el
asesor. Por ejemplo, 30 días de copias: lo borrado deja de existir del todo a los 30 días.

## Configurar

```
RETENTION=consentimientos=60,clientes=36,correos=24,accesos=24
```

- Los valores son meses: un número entero entre 1 y 600.
- Un tipo que no aparece no se borra.
- Si el texto no es válido, el servidor no arranca, para no aplicar una política equivocada.
- En producción sin `RETENTION`, el arranque lo advierte.
- Los números del ejemplo son ilustrativos, no una recomendación.

Antes de activar un plazo, mira qué borraría:

```
npm run conservacion -- simular --plazos "consentimientos=60,clientes=36,correos=24,accesos=24"
```

En el contenedor, el mismo comando es `node dist/scripts/conservacion.js simular …`. Hace los borrados dentro de
una transacción y la deshace: no borra nada.

Después de activarlo, `npm run conservacion -- historial` muestra la constancia de los últimos borrados.

## Si falla

- El fallo queda en `job_runs` (tarea `conservación`, estado `fallida`) y en el registro (`conservacion_fallida`).
- Llega un aviso al equipo (AF-31).
- Se reintenta solo a las 6 horas.
- Todo ocurre en una transacción: un fallo no deja un borrado a medias.
