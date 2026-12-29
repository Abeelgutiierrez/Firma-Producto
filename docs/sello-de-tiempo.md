# Sello de tiempo (AF-36)

Un sello de tiempo demuestra, sin tener que fiarse del estudio ni de ANAX, que un documento **ya existía en un momento y no ha cambiado desde
entonces**. Lo pone una autoridad externa. Si es un prestador cualificado, la ley presume que la fecha y el contenido son correctos, y quien lo niegue tiene que
demostrarlo (Reglamento (UE) 910/2014, eIDAS, art. 41.2; Ley de Enjuiciamiento Civil, art. 326.4).

Es la pieza que convierte «nuestro programa dice que se firmó ese día» en «un tercero lo certifica».

## Cómo funciona

1. La persona firma. El PDF se guarda y **nadie espera al sello**.
2. En segundo plano, la app calcula la huella SHA-256 del PDF y se la manda a la autoridad (protocolo RFC 3161). **Solo viaja la huella**: 32 bytes de los que
   no se puede sacar ningún dato.
3. La autoridad devuelve un sello firmado. La app comprueba que es de ese documento, que la firma es válida, que el certificado es de sellado y estaba vigente, y
   que la autoridad es la esperada (`TSA_TRUST`).
4. Guarda un segundo PDF, `…-sellado.pdf`, con el sello dentro (formato PAdES, `DocTimeStamp`). El original no se toca.

Desde ese momento, el cliente recibe el PDF sellado y «Comprobar que no se ha cambiado» también revisa el sello.

## Elegir autoridad

Tiene que ser un **prestador cualificado de sellos de tiempo**: aparece en la [lista de confianza de la UE](https://eidas.ec.europa.eu/efda/trust-services/browse/eidas/tls)
con un servicio «TSA/QTST» y estado «granted». En España la publica el Ministerio ([TSL.xml](https://tsl.digital.gob.es/TSL.xml)).

| Prestador | Dirección | Coste | Comprobado |
| --- | --- | --- | --- |
| Sectigo (Europe) SL, de Barcelona | `http://timestamp.sectigo.com/qualified` | Hoy, abierto y sin cobrar. Sus condiciones avisan de que puede cobrar por él | **Sí, el 28-12-2026**: sello real obtenido y verificado con la app en 0,6 s. La autoridad figura en la lista española como cualificada desde el 05-05-2021. |
| Firmaprofesional, Edatalia, Viafirma, Mensatek, Coloriuris, FNMT… | La da el proveedor, con usuario y contraseña | De pago | En la lista a esa fecha. Sin probar. |

**Recomendación:** empezar con Sectigo y valorar uno con contrato si el negocio crece. Un estudio firma unas decenas de consentimientos al día, y todo va en segundo plano. Lo que hay que saber de sus
[condiciones](https://www.sectigo.com/legal) (declaración 1.0.6, de 18-03-2026):

- Sin contrato **no dan ninguna garantía** ni se hacen responsables. Si un día deja de responder o empieza a cobrar, la app sigue funcionando sin sello y avisa.
- Piden al menos **15 segundos entre peticiones** automáticas. Es lo que hace la app (`TSA_INTERVAL`).
- Quien reciba un documento sellado tiene que poder consultar sus condiciones: al entregar un expediente, indica <https://www.sectigo.com/legal>.
- Piden comprobar que el certificado del sello no está revocado. La app comprueba la firma y la fecha del certificado, pero **no consulta la lista de revocados**: eso lo hace Acrobat o el validador
  de la Comisión Europea (más abajo).

Cambiar de proveedor es cambiar las variables. Los sellos ya puestos siguen valiendo.

## Configurar

| Variable | Qué es |
| --- | --- |
| `TSA_URL` | Dirección de la autoridad. Vacía: no se pide ningún sello, y el arranque lo advierte. |
| `TSA_TRUST` | Huellas SHA-256 de los certificados que se aceptan, separadas por comas. Sin ella vale cualquier autoridad: **ponla siempre en producción**. |
| `TSA_USER`, `TSA_PASSWORD` | Si el proveedor pide usuario y contraseña (secretos de Easypanel). |
| `TSA_INTERVAL` | Segundos entre peticiones. Por defecto, 15. |

Para Sectigo:

```
TSA_URL=http://timestamp.sectigo.com/qualified
TSA_TRUST=cd0a3e00a1bdae3a159fa9e3d70f8e664f560fdce16357cbe440ed0b0d88244f
```

`TSA_TRUST` es la huella de «Sectigo Qualified Time Stamping CA R35», la que figura en la lista española. Antes de ponerla en producción, compruébala tú también:

```sh
npm run sello -- probar        # pide un sello real para un documento de prueba y dice quién lo ha firmado
```

La dirección va por `http` y no es un descuido: lo que viaja es una huella, y la respuesta va firmada. Si alguien la cambia por el camino, la app la rechaza.

## Vigilarlo

```sh
npm run sello -- estado        # cuántos están sellados, en cola, con error o sin pedir
npm run sello -- reintentar    # vuelve a poner en cola los que han fallado
```

- Si falla, se reintenta a los 5 minutos, a los 20, a los 80 y después una vez al día, hasta 60 intentos. Al cuarto fallo avisa al equipo (`sello`).
- El consentimiento es válido aunque el sello tarde: el resto de las pruebas ya están guardadas.
- Al configurar `TSA_URL` por primera vez se sellan también los consentimientos anteriores, del más nuevo al más antiguo. Su sello prueba que existían ese día, no
  el día en que se firmaron.

## Comprobar un sello sin la app

- **Adobe Acrobat Reader:** abre el PDF sellado y mira el panel de firmas.
- **Validador de la Comisión Europea:** <https://ec.europa.eu/digital-building-blocks/DSS/webapp-demo/validation>. El documento lleva datos de salud:
  no subas uno real sin necesidad.

El certificado de la autoridad caduca al cabo de unos años. El sello se puso mientras valía, así que la prueba se conserva, pero algunos programas lo mostrarán con un aviso. Si el asesor fija un
plazo de conservación más largo que la vida de ese certificado, conviene volver a sellar los documentos antes de que caduque. La app todavía no lo hace.
