# Qué firma usamos y qué enseñar en una auditoría (AF-34, AF-35, AF-36)

> Análisis técnico de ANAX para el asesor. **No es asesoramiento jurídico**: tiene que confirmarlo el asesor del negocio (AF-23).

## La firma, en una frase

Firma con el dedo en la pantalla, **sin certificado digital**, con la identidad comprobada en persona, una copia exacta de lo firmado y un sello de tiempo cualificado.

## Por qué esta

- **La ley no exige un tipo de firma.** El Decret 90/2008 (art. 6.1) pide el consentimiento por escrito, previo y con la firma de la persona. No pide certificado.
- **Una firma electrónica no se puede rechazar por serlo** (eIDAS, art. 25.1). Su fuerza depende de lo bien que se pueda probar quién firmó, qué y cuándo, y eso es lo que
  refuerza la app.
- **Pedir certificado o DNI electrónico no compensa.** Muchos clientes no lo tienen a mano, y la persona está delante: comprobar su documento es más directo.
- **No se guardan datos biométricos.** Del trazo se guarda el dibujo, no la presión ni la velocidad. Así no entra en juego el art. 9 del RGPD por la firma, que obligaría a justificar mucho más.

En los términos de eIDAS la tratamos como una firma electrónica **simple con evidencias reforzadas**. No afirmamos que sea avanzada (art. 26) ni cualificada: nadie debe decirlo en un contrato, en la web ni en una inspección.

## Qué prueba cada cosa

| Pregunta | Cómo se responde | Dónde está |
| --- | --- | --- |
| ¿Quién firmó? | Alguien del equipo mira el documento original y lo confirma antes de empezar. Queda quién lo miró y cuándo | Historial, «Comprobado» |
| ¿Qué leyó y contestó? | Copia exacta, palabra por palabra, de la información, las preguntas, las respuestas y las casillas | `datos-firmados.json`, y el PDF |
| ¿Se ha cambiado algo? | Huella SHA-256 impresa en el PDF, historial encadenado con una clave que no está en la base, y una base que rechaza los cambios | «Comprobar que no se ha cambiado» |
| ¿Cuándo? | Hora del servidor y sello de tiempo de una autoridad externa | `…-sellado.pdf` |
| ¿Tuvo tiempo y pudo preguntar? | Puede recibir el enlace antes de la cita; lo declara al firmar, y el equipo repasa su salud con ella | Declaraciones y «Comprobado» |
| ¿Era menor? | Firma también quien lo representa. Con menos de 16 años, además, el escrito de madurez. El equipo lo confirma | Segunda firma y «Comprobado» |
| ¿Qué se le hizo y con qué? | Fecha, aplicador, y marca, lote, caducidad y registro de cada producto en cada sesión | Libro de registro y justificantes |

## Qué enseñar en una inspección

| Lo que pide la norma | Qué enseñar | Dónde |
| --- | --- | --- |
| Información por escrito (Decret 90/2008, art. 5.2) | El consentimiento: lleva la información completa que leyó | Panel, el consentimiento, «Documentos» |
| Consentimiento previo y firmado (art. 6.1) | El mismo PDF: la hora de la firma es anterior a la de la sesión | Lo mismo, y «Historial» |
| Menores (art. 6.2) | Las dos firmas y la comprobación del escrito de madurez. El escrito en papel lo guarda el estudio | Lo mismo |
| Documento acreditativo (art. 5.3) | El justificante de cada sesión, con el n.º de autorización | «Documentos» |
| Productos y lotes (art. 10.3) | El libro de registro, por fecha, lote o persona. Se imprime o se descarga | «Libro de registro» |
| Reacciones adversas (art. 10.5) | La lista, con la fecha en que se comunicaron a Salut | «Libro de registro», al final |
| Conservación de 3 años (arts. 7 y 10.3) | Nada se borra antes: la app no lo permite | [conservacion.md](conservacion.md) |
| Láser: información del fabricante y consulta médica (Reglamento (UE) 2022/2346, anexo VI) | Las comprobaciones del equipo y los parámetros de cada sesión | «Historial» y justificantes |
| Protección de datos | Quién ha visto cada consentimiento, los avisos de privacidad y el [bloque legal](legal/LEEME.md) | «Quién lo ha consultado», en cada consentimiento (solo el dueño) |

Para entregar un caso completo: **«Descargar el expediente»**. Es un ZIP con los documentos, la copia exacta, el historial, los productos, el resultado de la comprobación y las instrucciones para
verificarlo todo sin la app.

Lo que la app **no** cubre y el inspector también mirará: la autorización del local, la formación del personal, la esterilización, los residuos, las hojas de reclamación y las fichas de los productos.

## Lo que no hace, a propósito

- No decide si se puede hacer el servicio. Señala lo que hay que mirar y obliga a dejar escrita la decisión de una persona.
- No guarda foto del documento de identidad: para comprobar quién es alguien que está delante, basta con mirarlo. La AEPD considera excesivo pedir una copia en casos parecidos
  ([nota sobre hospedajes](https://www.aepd.es/guias/nota-aepd-registro-hospedajes.pdf)).
- No cambia nada de lo firmado. Una corrección es un hecho nuevo, y lo anterior se conserva.
