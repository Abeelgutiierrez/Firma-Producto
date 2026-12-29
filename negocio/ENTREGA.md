# Rossé Tattoo Studio: qué falta para abrir (AF-44)

Esta rama es la plantilla 1.0 con su marca. Solo cambia esta carpeta. Cómo se personaliza y cómo se traen las mejoras, en [LEEME.md](LEEME.md).

- [CUESTIONARIO.md](CUESTIONARIO.md): las preguntas para el estudio, listas para enviar.
- [easypanel.ejemplo.env](easypanel.ejemplo.env): las variables del servidor, sin valores.

## Qué necesita cada función

El programa está hecho y probado. Esto es lo que hay que conectar o decidir para que cada parte funcione en el estudio.

| Función | Qué necesita | Mientras falte |
| --- | --- | --- |
| Formulario y firma, en el móvil o en la tableta | Servidor, base, dominio con HTTPS, alta del estudio y contrato registrado | No se puede usar |
| Firmar con clientes reales | Además, textos revisados por el asesor | Solo pruebas con datos ficticios |
| Código QR y cartel | Dominio definitivo | No imprimir: si cambia, hay que repetirlos |
| Panel: comprobar, sesiones, clientes, libro de registro | Las cuentas de empleado, que crea el dueño en «Usuarios», y qué hace cada persona, en «Ajustes» | Todos salen en todos los servicios |
| Justificante | NIF, titular y n.º de autorización | Sale incompleto. El panel avisa si falta el NIF o la autorización, no si falta el titular |
| Copia y justificante por correo | Correo conectado | Hay que entregarlos en papel |
| Invitar al dueño y recuperar la contraseña | Correo conectado | El enlace del dueño lo enseña el comando del alta. Quien olvide la contraseña no puede recuperarla solo |
| Felicitación de cumpleaños | Correo conectado, y descuento decidido | No sale |
| Sello de tiempo | Autoridad elegida, `TSA_URL` y `TSA_TRUST` | La firma vale, pero la fecha solo la respalda ANAX |
| Copias de seguridad | `BACKUP_KEYS`, volumen y almacén en la UE | Si se pierde el servidor, se pierde todo |
| Avisos de fallos | `ALERT_EMAIL` o `ALERT_WEBHOOK_URL`, y vigilancia de `/health` | Nadie se entera de una avería |
| Borrado por plazo | Plazos del asesor en `RETENTION` | No se borra nada solo |
| Privacidad y aviso legal | Datos de ANAX en `OPERATOR_*` | Salen sin la empresa del programa |
| Piercing | Que el estudio lo confirme | Apagado |
| Láser | Respuesta por escrito del ayuntamiento y de Salut Pública ([laser.md](../docs/laser.md)) | Apagado |
| Catalán, formulario en papel, expediente y «Comprobar que no se ha cambiado» | Nada más | Funcionan |

## Orden para abrir

1. **Decidir** (Abel): cuenta de correo, autoridad de sellado, quién recibe los avisos y qué dominio se usa.
2. **Preguntar** (Abel): enviar el cuestionario al estudio y los textos al asesor (`npm run negocio -- textos`).
3. **Montar** (Alejandro): proyecto propio en Easypanel desde esta rama, con base, volumen, dominio y variables ([despliegue](../docs/despliegue.md)). Es una instalación nueva: no hay que migrar nada.
4. **Dar de alta** (ANAX), sin piercing ni láser hasta que se confirmen:

   ```sh
   node dist/scripts/estudios.js alta --nombre "Rossé Tattoo Studio" --slug rosse --servicios tatuaje,micropigmentacion \
     --responsable "…" --correo-responsable "…" --titular "…" --cif "…" --autorizacion "…" \
     --direccion "…" --ciudad "08700 Igualada" --telefono "…" --correo-estudio "…" --artistas "…"
   ```

   La dirección del formulario será `/s/rosse`: va en el código QR y no se cambia después.
5. **Registrar el contrato firmado**, con lo que se abre el formulario: `node dist/scripts/estudios.js activar …` ([estudios.md](../docs/estudios.md)).
6. **Comprobar:** `node dist/scripts/listo.js tu@correo`, con todo en ✔.
7. **Ensayar** una firma con datos ficticios en la tableta y en un móvil, y anularla con «Se firmó por error».
8. **Enseñar al equipo** y, al final, imprimir el cartel.

El alta, la activación, la invitación por correo, la primera entrada al panel y el formulario se ensayaron en local el 29-12-2026, con datos ficticios y un servidor de correo de prueba.

## Su marca

El aspecto es el de ANAX, con su logo siempre a la vista. Encima van los detalles del estudio:

| Qué se ve | De dónde sale |
| --- | --- |
| Topo oscuro `#3a332e` en la cabecera, los botones, el cartel, los correos y los PDF | Las paredes del local, un poco más oscuras para que el texto se lea bien |
| Dorado `#8a6a2f` en enlaces y destacados | La tira de luz que recorre las paredes |
| «Tu piel, tu historia.» | La frase de la pared del estudio. La versión catalana es nuestra: falta que la confirmen |

Colores y frase se han mirado en su Instagram; no se ha copiado ninguna imagen. `marca/nombre.png` y la letra Italiana son de una versión anterior y ya no se usan.

Cuando llegue el logo, con su permiso: `logo` y `logoImage` en oscuro, y `logoHeader` en claro para la cabecera.
