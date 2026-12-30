# El aspecto de ANAX Firma

La paleta, el logo y las letras son los de ANAX. La portada y las pantallas de entrada siguen su vídeo: la luz azulada, las hojas que caen, el móvil en el que se firma, el sello verde y el logo con volumen. **Ese aspecto no se cambia sin preguntar a Abel.**

Dentro de la aplicación, donde se trabaja, estas reglas hacen que se reconozca y que cada cosa que se ve sirva para algo.

- **El documento se escribe solo.** El formulario es una frase en primera persona que se completa con lo que se escribe. Lo que se lee al firmar es esa frase.
- **La zona se toca** en una figura hecha con los trazos redondos del logo (`src/views/figure.ts`). Es un atajo: lo que cuenta es el campo escrito. En el panel, la misma figura enseña dónde es.
- **El azul significa «te toca a ti»**: quien espera, el paso en el que está, el campo en el que se escribe. No se usa de adorno.
- **Tres trazos inclinados** dicen cómo va un consentimiento: firmado, comprobado y terminado.
- **Los apartados se separan con una raya y aire.** Sin tarjetas, sombras, degradados, etiquetas en píldora ni iconos que solo decoran.
- **Las cifras van en una frase** que dice qué significan. Un número suelto en grande no ayuda a decidir.
- **Unbounded solo en el título de la página** (en la portada, también en los de cada apartado); lo demás, en Instrument Sans.
- **Se mueve solo lo que explica algo**: los papeles que se van al firmar. Con «reducir movimiento» se queda quieto.

Los estilos están en `public/styles.css` (todo) y `public/portada.css` (la portada). Los colores y las letras salen de `src/catalogue/theme.ts`.
