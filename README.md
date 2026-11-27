# ARINC-429-completo

Aplicación web local para administrar instrumentos, registrar envíos y generar
palabras ARINC 429 de prueba de 32 bits. La etapa 5 permite enviar el valor
hexadecimal de una palabra por USB serial a un Arduino compatible. La etapa 6
agrega un cálculo visual independiente de tensión simulada. Ninguna de estas
funciones genera una señal eléctrica ARINC 429 ni conecta instrumentos
aeronáuticos.

## Estructura

- `index.html`: página inicial y punto de entrada de la aplicación.
- `src\css\styles.css`: estilos y diseño adaptable a pantallas pequeñas.
- `src\js\app.js`: CRUD, validaciones, persistencia y presentación de resultados.
- `src\js\arinc429.js`: codificador y verificador independiente de palabras.
- `src\js\serial.js`: protocolo de texto serial, conexión Web Serial y modo simulado.
- `src\js\voltage-output.js`: cálculo aislado para la simulación de salida de tensión.
- `arduino\ARINC429_Receiver.ino`: receptor de texto para Arduino; no controla pines
  ni genera señal eléctrica ARINC 429.
- `tests\arinc429-tests.html` y `tests\arinc429-tests.js`: pruebas automáticas
  ejecutables en el navegador, sin dependencias.
- `tests\serial-tests.html` y `tests\serial-tests.js`: pruebas simuladas del
  protocolo y del ciclo de conexión/envío, sin hardware.
- `tests\voltage-output-tests.html` y `tests\voltage-output-tests.js`: pruebas
  del cálculo, validación del rango y rechazo de palabras inválidas.

## Programas y dependencias

- Para utilizar la aplicación y sus pruebas: Microsoft Edge o Google Chrome
  actualizados. No hay dependencias de terceros ni hace falta instalar Node.js.
- Para Web Serial: Edge o Chrome actualizado y un origen seguro. En desarrollo,
  `http://localhost` se considera seguro. La comunicación USB serial es solo
  transporte de texto y no equivale al bus ARINC 429.
- Para cargar el receptor: Arduino IDE y una placa Arduino compatible con USB
  serial. La velocidad inicial del sketch es 115200 baud.

## Configuración y límites de la simulación

- Los instrumentos guardan Label como tres dígitos octales (`000`–`377`), SDI,
  formato, resolución, SSM y unidad.
- El perfil de prueba BNR usa bits 11–29 como entero con signo en complemento a
  dos. La resolución significa unidades de ingeniería por cuenta codificada; el
  valor debe coincidir con una cuenta representable.
- El perfil de prueba BCD es deliberadamente limitado: cuatro dígitos decimales
  empaquetados en bits 11–26, bits 27–29 en cero y sin signo. No pretende ser la
  definición BCD de un Label aeronáutico real.
- SSM se guarda y muestra como dos bits crudos; no se le asigna semántica. Los
  Labels por defecto `000` y los demás valores iniciales son datos de prueba, no
  asignaciones aeronáuticas.
- La representación hexadecimal es el entero convencional de 32 bits. La vista
  binaria se agrupa de bit 32 a bit 1; en el bus, la secuencia se transmite del
  bit 1 al 32. El Label se ingresa en octal con numeración MSB-first: al ubicarlo
  en el byte bajo de la palabra, sus ocho bits se invierten para que el Label
  salga MSB-first. Como ejemplo de orden, el valor de prueba octal `213` (byte
  `8B`) ocupa `D1` en el byte de palabra.
- La paridad se calcula para que los 32 bits contengan un número impar de unos.

Estas reglas de formato no reemplazan la documentación oficial ni una
configuración específica por Label. No usar esta simulación para diseñar,
certificar o conectar equipos reales.

## Comprobar la codificación ARINC 429

1. Abrí `index.html` en Edge o Chrome.
2. Registrá o editá un instrumento. Revisá que el panel identifique la
   configuración como simulada y completá Label octal, SDI, BNR/BCD, resolución,
   SSM y unidad.
3. Registrá un envío válido. Se debe mostrar la palabra binaria agrupada, el
   hexadecimal de ocho dígitos, los campos, el conteo de unos y el resultado de
   verificación. **Ver palabra** permite volver a mostrar el resultado.
4. Probá valores fuera de límites, incompatibles con la resolución, fuera del
   rango BNR y casos no admitidos por el perfil BCD. No deben generar palabras.
5. Los envíos anteriores a esta etapa conservan su número/fecha, pero no se les
   inventa una palabra retroactiva: editá y guardá el envío para generarla.
6. Abrí `tests\arinc429-tests.html`. Debe indicar que todas las pruebas
   simuladas pasaron, incluyendo Label octal, 32 bits, hexadecimal, paridad
   impar, límites, BNR y BCD.

Las pruebas usan valores sintéticos identificados como simulaciones. No
constituyen Labels aeronáuticos ni configuraciones de equipos reales.

## Persistencia

Los instrumentos y envíos se guardan en las claves `arinc429.instruments.v1` y
`arinc429.shipments.v1` del `localStorage` del navegador actual. Los
instrumentos existentes sin configuración reciben una configuración de prueba
editable y la aplicación lo informa al cargarlos. Los envíos históricos no se
recodifican automáticamente.

## Etapa 5: comunicación serial USB

### Iniciar el servidor local

La aplicación puede abrirse como archivo para las etapas anteriores, pero para
usar Web Serial iniciá un servidor desde PowerShell en la carpeta del proyecto:

```powershell
cd C:\Users\dylan\SOSA\ARINC-429---completo
py -m http.server 8000
```

Si el comando `py` no está disponible, probá `python -m http.server 8000`.
Dejá esa terminal abierta y navegá a `http://localhost:8000`. Para detener el
servidor, usá Ctrl+C en esa terminal.

El navegador separa el `localStorage` de `file://` y `http://localhost:8000`.
Por eso, los registros guardados al abrir el archivo directamente no aparecen
automáticamente en el origen del servidor; siguen intactos en el origen
anterior. No borres los datos antiguos antes de verificar qué origen estás
usando.

### Cargar y conectar el Arduino

1. Abrí `arduino\ARINC429_Receiver.ino` en Arduino IDE. Seleccioná la placa y
   el puerto USB correctos y cargá el sketch. El receptor usa 115200 baud por
   defecto; si cambiás el baud rate en la aplicación, cambiá también
   `SERIAL_BAUD_RATE` en el sketch y volvé a cargarlo.
2. Cerrá el Monitor Serial del IDE antes de conectar desde el navegador: el
   puerto normalmente solo puede ser abierto por una aplicación a la vez.
3. En `http://localhost:8000`, elegí 115200 baud y presioná **Conectar Arduino**.
   Aceptá el selector de puerto del navegador y elegí la placa.
4. Seleccioná un envío que ya tenga una palabra válida y presioná
   **Enviar palabra ARINC 429**. La aplicación espera el ACK con la misma
   palabra; informa errores, respuesta inesperada, desconexión o timeout.
5. Si Web Serial no está disponible, **Probar en modo simulado** verifica el
   protocolo localmente. Su confirmación no proviene de un Arduino ni representa
   una transmisión por USB.

### Protocolo de texto

- Solicitud ASCII: `ARINC429:<HEX8>\n`, donde `<HEX8>` son exactamente ocho
  dígitos hexadecimales en mayúsculas. Ejemplo: `ARINC429:5FFFFDD1` seguido
  por salto de línea.
- El Arduino muestra `RX ARINC429:<HEX8>\n` como diagnóstico; la aplicación
  reconoce y descarta esa línea informativa mientras espera la confirmación.
- Confirmación: `OK ARINC429:<HEX8>\n`. El navegador comprueba que la palabra
  confirmada coincida exactamente con la enviada.
- Mensaje inválido: `ERR FORMAT\n`.
- El Arduino imprime la palabra recibida en el Monitor Serial y responde con
  la confirmación. El firmware únicamente recibe y muestra texto; no transmite
  por ningún pin ni genera niveles eléctricos ARINC 429.

### Pruebas seriales

Abrí `tests\serial-tests.html` en Edge/Chrome. Las pruebas utilizan un puerto
serial falso para verificar conexión, desconexión, baud rate, trama, ACK,
rechazo de formato y confirmación de palabra distinta. También probá
`tests\arinc429-tests.html` para comprobar que la codificación existente sigue
funcionando.

**Seguridad:** nunca conectes esta salida USB directamente a instrumentos
aeronáuticos. Un Arduino conectado por USB no es un transmisor ARINC 429. La
salida eléctrica queda fuera de esta etapa y requerirá hardware diseñado,
aislado y validado de forma independiente.

## Etapa 6: salida de tensión simulada

1. Abrí la sección **SALIDA DE TENSIÓN** y seleccioná un envío que ya tenga una
   palabra ARINC 429 válida.
2. Configurá los extremos de tensión entre 0 y 5 V. El sistema escala
   linealmente el rango del instrumento seleccionado hacia ese intervalo y
   presenta el resultado con resolución de 0.001 V.
3. La sección muestra instrumento, valor, unidad, tensión calculada y un
   indicador visual. Todo el módulo se implementa en
   `src\js\voltage-output.js`, separado de los CRUD y de la comunicación serial.
4. Abrí `tests\voltage-output-tests.html` para comprobar los extremos, el punto
   medio, un rango personalizado y el rechazo de valores o palabras inválidos.

El límite de 5 V es solo un máximo impuesto a esta simulación de software. El
indicador no mide ni genera voltaje real, no representa una forma de onda ARINC
429 y no debe conectarse a Arduino, circuitos o equipos aeronáuticos. Una salida
física futura requerirá un diseño electrónico apropiado, validación e
instrumentación independiente.

Como referencia explicativa de la numeración y orden de bits se consultó
[ARINC 429: bit numbering, transmission order, and bit significance](https://en.wikipedia.org/wiki/ARINC_429#Bit_numbering,_transmission_order,_and_bit_significance).
Para cualquier implementación real prevalecen la especificación oficial
aplicable y la definición de datos del equipo/Label; esta aplicación no es una
implementación certificada.
