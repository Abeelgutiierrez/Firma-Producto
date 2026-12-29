# Qué hacer si hay una brecha de datos

> **Borrador pendiente del asesor.** Artículos 33 y 34 del RGPD. Conviene leerlo antes de necesitarlo.

**Es una brecha** si alguien ha visto datos que no debía, si se han perdido o si se han cambiado, aunque sea sin querer. Ejemplos: una contraseña robada, un correo enviado a otra persona, un móvil con la sesión abierta que desaparece, una base borrada sin copia.

## Los plazos

| Quién | A quién avisa | Cuándo |
| --- | --- | --- |
| Quien la descubra | Al dueño del estudio y a ANAX | En el momento |
| ANAX, si es suya o de un proveedor | Al estudio | En 24 horas como máximo |
| **El estudio** | A la **AEPD**, si puede perjudicar a las personas | En **72 horas** desde que lo sabe, contando fines de semana. Si falta información, se avisa igual y se completa después |
| **El estudio** | A **las personas afectadas**, si el riesgo para ellas es alto | Sin retraso, con palabras claras |

## Paso a paso

1. **Para el daño.** Cambia la contraseña afectada («Mi cuenta», cierra las demás sesiones), quita el acceso a quien toque («Usuarios») y, si es del servidor, que ANAX lo aísle. No borres nada: hace falta para saber qué ha pasado.
2. **Apunta la hora** en que lo has sabido. Desde ahí cuentan las 72 horas.
3. **Averigua qué ha pasado:** qué datos, de cuántas personas, desde cuándo y quién ha podido verlos.
   - En cada consentimiento, «Quién lo ha consultado» dice quién, cuándo y desde qué dirección.
   - ANAX puede sacar el registro de accesos completo y los registros del servidor.
4. **Valora el riesgo.** Con datos de salud suele ser alto. Los datos cifrados cuya clave no se ha visto comprometida bajan mucho el riesgo. La herramienta [Asesora Brecha](https://www.aepd.es/guias-y-herramientas/herramientas/asesora-brecha) de la AEPD ayuda a decidir; no decide por ti.
5. **Notifica a la AEPD** en su [sede electrónica](https://sedeagpd.gob.es/), si toca. Hace falta certificado digital o Cl@ve.
6. **Avisa a las personas**, si toca. Usa el modelo de abajo.
7. **Apúntalo siempre**, también si no se notifica: qué pasó, qué efectos tuvo, qué se hizo y por qué se decidió avisar o no (RGPD, art. 33.5).
8. **Arréglalo** para que no se repita, y revisa la [evaluación de impacto](evaluacion-impacto.md).

## Si se sospecha de las claves

- **`DATA_KEYS`:** crea una nueva y vuelve a cifrar todo el mismo día ([claves.md](../claves.md)). Quien ya tenga una copia de la base y la clave antigua seguirá pudiendo leerla: cuenta como brecha.
- **`BACKUP_KEYS`:** crea otra, haz una copia nueva y borra las anteriores en cuanto la nueva esté comprobada ([copias.md](../copias.md)).
- **Contraseña de la base, contraseña del correo (o clave de Brevo) o del almacén de copias:** cámbialas en el proveedor y en los secretos de Easypanel.

## Modelo para avisar a las personas

> Hola, [nombre]:
>
> El [fecha] descubrimos que [qué ha pasado, en una frase]. Afecta a estos datos tuyos: [cuáles].
>
> Qué puede pasar: [consecuencias probables].
>
> Qué hemos hecho: [medidas].
>
> Qué puedes hacer tú: [por ejemplo, desconfiar de llamadas o correos que usen estos datos].
>
> Si tienes dudas, escríbenos a [correo] o llámanos al [teléfono]. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).
>
> [Titular del estudio]

## Registro de brechas

El estudio y ANAX llevan el suyo, fuera del repositorio, con estas columnas: n.º, fecha en que se supo, qué pasó, datos y personas afectadas, riesgo, notificada a la AEPD (sí o no, y por qué), avisadas las personas (sí o no, y por qué), medidas, fecha de cierre.
