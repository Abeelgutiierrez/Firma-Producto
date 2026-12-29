# Conservación y borrado de datos (AF-25, AF-40)

El servidor borra solo lo que ha cumplido su plazo: al arrancar y cada 6 horas. **Los plazos los fija el asesor (AF-23).** Mientras `RETENTION` esté vacía no se borra nada por plazo, y el arranque lo advierte.

## Los plazos

| Tipo | Qué incluye | Cuenta desde | Mínimo |
| --- | --- | --- | --- |
| `consentimientos` | El consentimiento con sus documentos, su salud, sus sesiones, productos y lotes, su historial, sus enlaces y sus correos. Van juntos: el PDF lo contiene todo | La firma o, si es posterior, la última sesión registrada o la última reacción anotada | **36 meses** (Decret 90/2008, arts. 7 y 10.3). La app no arranca con menos |
| `clientes` | La ficha de quien ya no tiene ningún consentimiento, con sus correos | Su última actualización | — |
| `correos` | Correos enviados, de cualquier tipo | El envío | — |
| `accesos` | Quién ha consultado qué | Cada entrada | — |

Se borran siempre, sin configurar nada: sesiones y enlaces caducados, PDF de una firma que falló a medias (tras un día) y resultados de las tareas (a los 90 días).

**Cuánto poner.** 3 años es el mínimo legal. Las reclamaciones por daños pueden llegar más tarde, y eso puede justificar un plazo mayor: lo decide el asesor, y tiene que quedar escrito el porqué.

## Cuando alguien pide que se borren sus datos

En su ficha, «Borrar sus datos» (solo el dueño). La app elige según la ley:

| Situación | Qué hace |
| --- | --- |
| No tiene consentimientos, o ya han cumplido el plazo | **Borra** la ficha y todo lo suyo, en el momento |
| Tiene consentimientos que hay que conservar | **Bloquea** (Ley Orgánica 3/2018, art. 32): desaparece de listas y búsquedas, se borran sus correos, dejan de valer sus enlaces y no recibe nada más |

- Lo bloqueado **se borra solo** al cumplir los 36 meses (o el plazo de `consentimientos`, si es mayor), aunque no haya `RETENTION`.
- Mientras tanto solo se enseña a una inspección o a un juez: el dueño puede incluirlo en el libro de registro con la casilla «Incluir las fichas bloqueadas».
- Si la persona vuelve y firma otra vez, su ficha se abre cuando el equipo comprueba su documento. Lo de antes sigue bloqueado.

Hay un mes para contestarle (RGPD, art. 12.3), también cuando no se puede borrar todo: hay que explicarle por qué.

## Configurar

```
RETENTION=consentimientos=60,clientes=36,correos=24,accesos=24
```

- Son meses, de 1 a 600. Un tipo que no aparece no se borra. Los números del ejemplo no son una recomendación.
- Si el texto no es válido, el servidor no arranca: mejor eso que aplicar una política equivocada.

Antes de activar un plazo, mira qué borraría. Lo hace de verdad dentro de una transacción y la deshace:

```sh
npm run conservacion -- simular --plazos "consentimientos=60,clientes=36,correos=24,accesos=24"
npm run conservacion -- historial      # constancia de los últimos borrados
```

En la imagen Docker: `node dist/scripts/conservacion.js <orden>`.

## La constancia

`purge_log` guarda, sin plazo, cada borrado: fecha, estudio, tipo, cuántos y con qué plazos. Es la prueba de que se cumple la política y no lleva ningún dato personal.

## Las copias de seguridad

Lo que se borra de la base sigue en las copias hasta que caducan (`BACKUP_DAYS`, 30 días). Tras un borrado a petición de alguien se hace otra copia en menos de una hora, para que la última nunca lo devuelva. Si hay que
restaurar una anterior, hay que repetir los borrados: [copias.md](copias.md#si-no-se-puede-usar-la-última-copia).

## Si falla

Llega un aviso (`conservación:fallida`), queda en `job_runs` y se reintenta a las 6 horas. Todo va en una transacción: nunca queda un borrado a medias.
