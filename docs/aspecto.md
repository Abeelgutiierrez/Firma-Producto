# El aspecto de ANAX Firma

La paleta, el logo y las letras son los de ANAX. La portada y las pantallas de entrada siguen su vídeo: la luz azulada, las hojas que caen, el móvil en el que se firma, el sello verde y el logo con volumen. **Ese aspecto no se cambia sin preguntar a Abel.**

Dentro de la aplicación se sigue el mismo mundo: **los consentimientos son hojas de papel que se guardan en un archivador.** Cada cosa que se ve sirve para algo.

- **El panel es un archivador.** Las pestañas son los apartados y la abierta es del mismo papel que la página. Detrás, la luz del vídeo; arriba, el logo con volumen.
- **Un consentimiento es una hoja.** En «Hoy» están encima de la mesa las que esperan, un poco torcidas. Al abrir una, su ficha es la hoja, con la firma en tinta azul. Solo es una hoja lo que en la vida real sería un papel: lo demás va en la página, sin tarjetas.
- **El sello se pone cuando algo se ha comprobado**: verde si está bien, rojo si falla. No se usa de adorno.
- **El documento se escribe solo.** En el formulario, la frase en primera persona se completa sobre una hoja y lo que escribe la persona sale en tinta azul. Lo que se lee al firmar es esa frase.
- **La zona se toca** en una figura hecha con los trazos redondos del logo (`src/views/figure.ts`). Es un atajo: lo que cuenta es el campo escrito. En el panel, la misma figura enseña dónde es.
- **El azul es para lo que toca hacer y para la tinta**: el botón principal, el paso en el que está, el campo en el que se escribe, lo que ha escrito la persona.
- **Tres trazos inclinados** dicen cómo va un consentimiento: firmado, comprobado y terminado.
- **Los apartados se separan con aire y un título en Unbounded.** Las rayas negras, solo para los días del archivo y para firmar encima.
- **Las cifras van en una frase** que dice qué significan. Un número suelto en grande no ayuda a decidir.
- **Se mueve solo lo que responde a algo**: la hoja que se levanta al señalarla, los papeles que se van al firmar. Con «reducir movimiento» se queda quieto.

Los estilos están en `public/styles.css` (todo) y `public/portada.css` (la portada). Los colores y las letras salen de `src/catalogue/theme.ts`.
