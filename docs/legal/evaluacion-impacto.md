# Evaluación de impacto en la protección de datos

> **Borrador pendiente del asesor.** Artículo 35 del RGPD. La hace el estudio, que es el responsable; ANAX aporta la parte técnica. Cópiala, complétala y guárdala fuera del repositorio.

## 1. ¿Hace falta?

Lo prudente es hacerla. La AEPD la pide, en general, cuando un tratamiento reúne dos o más criterios de [su lista](https://www.aepd.es/documento/listas-dpia-es-35-4.pdf). Aquí pueden darse dos:

- **Categorías especiales de datos**: el cuestionario de salud.
- **Personas vulnerables**: menores de edad y adultos que necesitan apoyo.

No hay perfiles, decisiones automáticas, datos biométricos ni vigilancia, y un estudio no trabaja a gran escala.

## 2. Qué se hace

1. La persona abre el formulario en su móvil (código QR) o en la tableta del estudio.
2. Lee la información, da sus datos, contesta sobre su salud y firma con el dedo. Si es menor, firma también quien lo representa.
3. Alguien del equipo mira su documento, repasa la salud con ella y lo confirma.
4. Recibe un correo con un enlace a su copia, que abre con su fecha de nacimiento.
5. Se hace el servicio y se anotan productos y lotes. Recibe el justificante.
6. Todo se guarda el plazo legal y después se borra.

**Quién interviene:** el estudio (responsable), ANAX (encargado) y los proveedores de servidor, correo y copias (subencargados, en la UE). Datos y plazos: [registro de actividades](registro-tratamientos.md).

## 3. ¿Es necesario y proporcionado?

| Pregunta | Respuesta |
| --- | --- |
| ¿Hacen falta estos datos? | Identidad, consentimiento y productos los exige el Decret 90/2008. La salud hace falta para no causar daño, y solo se pregunta lo que afecta a cada servicio |
| ¿Se podría con menos? | No se pide dirección salvo que el negocio la active, no se guarda copia del documento, el correo es voluntario y del trazo no se guarda presión ni velocidad |
| ¿Se informa? | Antes de firmar, por escrito, en castellano y catalán, con la página de privacidad a un clic |
| ¿Es libre el consentimiento? | Lo voluntario (promociones, fotos) va aparte, sin marcar, y no condiciona el servicio |
| ¿Se pueden ejercer los derechos? | Sí: ver, corregir, descargar, borrar o bloquear, desde el panel. Las promociones, con un clic en el correo |
| ¿Cuánto se guarda? | El mínimo legal, salvo que el asesor justifique más. El borrado es automático |

## 4. Riesgos

Probabilidad e impacto de 1 (bajo) a 4 (muy alto), **antes** y **después** de las medidas. Es una propuesta: el estudio y el asesor tienen que valorarla.

| Riesgo para la persona | Antes | Medidas | Después |
| --- | --- | --- | --- |
| Alguien de fuera lee su salud | 2 × 4 | Cifrado con la clave fuera de la base, HTTPS, límites de intentos, copias cifradas con otra clave | 1 × 4 |
| Alguien del equipo mira sin necesidad | 3 × 3 | Cuentas personales, permisos, registro de accesos a la vista del dueño, salud fuera de los listados | 2 × 3 |
| La siguiente persona ve sus datos en la tableta | 3 × 3 | Modo mostrador: se borra al terminar o si nadie la toca, sin autocompletar ni enseñar datos de otros | 1 × 3 |
| El correo llega a quien no es | 2 × 3 | Se envía después de comprobar los datos. Lleva un enlace y no el documento, pide la fecha de nacimiento, caduca a los 30 días y reenviarlo anula el anterior | 1 × 2 |
| Firma alguien que no es, o un menor sin permiso | 2 × 4 | Documento original comprobado por una persona, edad calculada, segunda firma y escrito de madurez | 1 × 4 |
| Se pierden los datos y no hay prueba | 2 × 3 | Copia diaria fuera del servidor, comprobada, y restauración ensayada | 1 × 3 |
| Se cambia lo que firmó | 1 × 4 | Huella, historial encadenado, base que rechaza cambios y sello de tiempo | 1 × 2 |
| Se guarda para siempre | 3 × 2 | Borrado por plazo, y bloqueo y borrado si lo pide | 1 × 2 |
| Recibe publicidad que no quiere | 2 × 2 | Casilla sin marcar, baja con un clic, y cada envío lo comprueba | 1 × 1 |
| El programa decide mal por el profesional | 2 × 4 | No decide: señala, pide informe médico cuando toca y obliga a escribir la decisión | 1 × 3 |

## 5. Lo que queda por hacer

- [ ] Comprobar en el servidor real la restauración de una copia ([copias.md](../copias.md)).
- [ ] Firmar los contratos con los subencargados y confirmar que están en la UE.
- [ ] Fijar los plazos (`RETENTION`).
- [ ] Explicar al equipo cómo usar el panel, qué no se comparte y a quién avisar si pasa algo.
- [ ] Bloqueo automático de pantalla en los dispositivos del estudio.
- [ ] Preguntar su opinión a alguna persona del equipo y a algún cliente (RGPD, art. 35.9).

## 6. Conclusión

Con las medidas aplicadas y los puntos anteriores cerrados, el riesgo que queda es **bajo o medio** y no parece necesaria la consulta previa a la autoridad (RGPD, art. 36). [Decisión y firma del responsable, con fecha.]

Se revisa una vez al año y cuando cambie algo importante: un servicio nuevo, un proveedor, un tipo de dato o después de una brecha.
