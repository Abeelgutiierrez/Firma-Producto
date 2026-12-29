# Bloque legal

> **Borradores de ANAX para el asesor.** No son asesoramiento jurídico y no se firman ni se usan hasta que el asesor los revise (AF-23, AF-24). Aquí no se escriben datos reales: los
> documentos rellenados y firmados se guardan fuera del repositorio.

| Documento | Para qué | Quién lo necesita | Estado |
| --- | --- | --- | --- |
| Textos del consentimiento, por servicio e idioma | Lo que lee y firma cada persona | Cada negocio | Borrador. Se generan con `npm run negocio -- textos` |
| Avisos de privacidad y legal | Las páginas `/privacidad` y `/aviso-legal` | Cada negocio y ANAX | Borrador, publicado en la app con su fecha |
| [Aprobación de los textos](aprobacion-textos.md) | Que cada estudio ha leído los textos comunes y los da por buenos, y si los ha revisado un asesor | Los dos lo firman | Listo para rellenar |
| [Contrato de encargado](contrato-encargado.md) | Lo que ANAX puede hacer con los datos del estudio (RGPD, art. 28) | Los dos lo firman | Borrador `DPA-2027-01` |
| [Registro de actividades](registro-tratamientos.md) | Qué datos se tratan, para qué y cuánto tiempo (RGPD, art. 30) | Uno el estudio y otro ANAX | Borrador |
| [Evaluación de impacto](evaluacion-impacto.md) | Riesgos para las personas y cómo se reducen (RGPD, art. 35) | El estudio, con ayuda de ANAX | Borrador |
| [Protocolo de brechas](brechas.md) | Qué hacer si se pierden o se ven datos (RGPD, arts. 33 y 34) | Los dos | Borrador |

## Quién es quién

- **El estudio es el responsable** de los datos de sus clientes: decide para qué se usan, y es quien contesta a las personas y a la autoridad.
- **ANAX es el encargado**: los guarda y los procesa siguiendo las instrucciones del estudio.
- **Los proveedores de ANAX** (servidor, correo, copias) son subencargados.
- De las **cuentas del panel** (nombre, correo y accesos del equipo), el responsable es ANAX, junto con el estudio en lo que toca a sus trabajadores.

## Lo que tiene que decidir el asesor

1. Los textos de cada servicio, y si la **edad mínima** es la correcta: la plantilla admite menores con representante en tatuaje, piercing y micropigmentación, como permite el Decret 90/2008.
2. **Plazos de conservación** ([conservacion.md](../conservacion.md)). La ley exige 3 años como mínimo. Las reclamaciones por daños pueden llegar después, y eso puede justificar más tiempo.
3. Si el tipo de firma es suficiente para el negocio ([firma.md](../firma.md)).
4. Si el estudio puede hacer **láser** ([laser.md](../laser.md)).
5. Si hace falta **delegado de protección de datos**. En principio no: un estudio no trata datos de salud a gran escala (RGPD, art. 37.1.c). ANAX tiene que valorarlo aparte, porque los guarda para muchos estudios.
6. El contrato de encargado, la evaluación de impacto y el protocolo de brechas.
7. Si las promociones de cumpleaños, tal como están, cumplen la LSSI (art. 21): casilla sin marcar, baja en cada correo y ningún envío a quien no la marcó.
