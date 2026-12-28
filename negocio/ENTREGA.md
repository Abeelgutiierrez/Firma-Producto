# Rossé Tattoo Studio: qué es suyo y qué falta (AF-44)

Esta rama es la plantilla 1.0 con su marca. Solo cambia esta carpeta. Cómo se personaliza y cómo se traen las mejoras, en [LEEME.md](LEEME.md).

## Su marca

| Qué se ve | De dónde sale |
| --- | --- |
| Papel `#ede8e4` y tinta `#191411` | Los dos colores de su logo |
| Cabecera y portada topo `#4f4a46`, con una línea de luz | Las paredes del local y la tira de luz ondulada que las recorre. En el formulario la luz avanza con cada paso, y al final se firma sobre esa misma línea |
| «Tu piel, tu historia.» | La frase de la pared del estudio |
| Titulares en Italiana | La letra libre más parecida a la de su logo ([licencia](marca/LICENCIA-italiana.txt)). Lo demás va en la de la plantilla, que se lee mejor en pequeño |
| Latón `#775a20` en enlaces, correos y PDF | El dorado de esa luz, oscurecido para que se lea sobre el papel |

Colores y frase se han mirado en su Instagram; no se ha copiado ninguna imagen. `marca/nombre.png` es el nombre escrito con esa letra: **no es su logo**.

## Qué tiene que aportar el estudio

Los datos van en el panel, en «Ajustes», nunca en este repositorio.

- [ ] **El logo original**, en SVG o en PNG con fondo transparente, en oscuro (`logo`, `logoImage`) y en claro para la cabecera (`logoHeader`), y su permiso para usarlo.
- [ ] Titular, NIF, dirección, teléfono, correo y **n.º de autorización** del estudio.
- [ ] **Quién trabaja y qué hace cada persona.** Solo sale en el formulario quien hace ese servicio.
- [ ] Nombre y correo de quien llevará el panel.
- [ ] Desde qué edad atienden. La plantilla admite menores con su madre, su padre o su tutor, y con certificado de madurez si tienen menos de 16 años; el láser, solo desde los 18.
- [ ] El contrato de encargado, firmado ([contrato](../docs/legal/contrato-encargado.md)).
- [ ] La dirección web definitiva, antes de imprimir el código QR.

Por contestar:

- [ ] **¿Hacen piercing?** Su Instagram dice que sí. El servicio está preparado y se enciende o se apaga en «Ajustes».
- [ ] **¿Con qué aparato hacen el láser, y quién?** No se activa hasta tener por escrito la respuesta del ayuntamiento y de Salut Pública: qué preguntar, en [laser.md](../docs/laser.md).

## Ponerlo en marcha

Un proyecto propio en Easypanel, desde esta rama, con su base, sus claves y su dominio ([despliegue](../docs/despliegue.md)). El alta, sin piercing ni láser hasta que se confirmen:

```sh
node dist/scripts/estudios.js alta --nombre "Rossé Tattoo Studio" --slug rosse --servicios tatuaje,micropigmentacion \
  --responsable "…" --correo-responsable "…" --titular "…" --cif "…" --autorizacion "…" \
  --direccion "…" --ciudad "08700 Igualada" --telefono "…" --correo-estudio "…" --artistas "…"
```

El resto de pasos, en [estudios.md](../docs/estudios.md). La dirección del formulario será `/s/rosse`: va en el código QR y no se cambia después.
