const results = document.querySelector("#serial-test-results");
const summary = document.querySelector("#serial-test-summary");
const tests = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name, run) {
  tests.push({ name, run });
}

class FakePort extends EventTarget {
  constructor(responseFactory) {
    super();
    this.responseFactory = responseFactory;
    this.isOpen = false;
    this.baudRate = null;
    this.writtenMessages = [];
  }

  async open(options) {
    this.isOpen = true;
    this.baudRate = options.baudRate;
    let readableController;
    const encoder = new TextEncoder();

    this.readable = new ReadableStream({
      start(controller) {
        readableController = controller;
      },
    });

    this.writable = new WritableStream({
      write: async (bytes) => {
        const message = new TextDecoder().decode(bytes);
        this.writtenMessages.push(message);
        const response = this.responseFactory(message);

        if (response) {
          readableController.enqueue(encoder.encode(`${response}\r\n`));
        }
      },
    });
    this.readableController = readableController;
  }

  getInfo() {
    return { usbVendorId: 0x2341, usbProductId: 0x0043 };
  }

  async close() {
    this.isOpen = false;
    try {
      this.readableController.close();
    } catch {
      // The fake readable stream may already have been canceled.
    }
  }
}

class FakeSerialApi {
  constructor(responseFactory) {
    this.port = new FakePort(responseFactory);
  }

  async requestPort() {
    return this.port;
  }
}

function simulatedAck(message) {
  const hexadecimal = ARINCSerial.parseCommand(message.trim());
  return hexadecimal
    ? `RX ARINC429:${hexadecimal}\nOK ARINC429:${hexadecimal}`
    : "ERR FORMAT";
}

test("Conecta al puerto elegido con el baud rate indicado", async () => {
  const serialApi = new FakeSerialApi(simulatedAck);
  const controller = ARINCSerial.createSerialController({
    serialApi,
    secureContext: true,
    ackTimeoutMs: 200,
  });

  const state = await controller.connect(115200);
  assert(state.connected, "El controlador no informó conexión.");
  assert(state.portLabel.includes("VID 2341"), "No mostró información del puerto.");
  assert(serialApi.port.baudRate === 115200, "No aplicó el baud rate elegido.");
  await controller.disconnect();
  assert(!controller.getState().connected, "La desconexión no se reflejó en el estado.");
  assert(!serialApi.port.isOpen, "El puerto falso quedó abierto.");
});

test("Envía la palabra en el formato acordado y recibe su confirmación", async () => {
  const serialApi = new FakeSerialApi(simulatedAck);
  const controller = ARINCSerial.createSerialController({
    serialApi,
    secureContext: true,
    ackTimeoutMs: 200,
  });

  await controller.connect(57600);
  const sent = await controller.sendWord("5ffffdd1");
  assert(
    serialApi.port.writtenMessages[0] === "ARINC429:5FFFFDD1\n",
    "El mensaje no coincide con el protocolo documentado.",
  );
  assert(sent.response === "OK ARINC429:5FFFFDD1", "No se validó la confirmación recibida.");
  assert(!sent.simulated, "El puerto falso fue reportado como modo de simulación de interfaz.");
  await controller.disconnect();
});

test("Rechaza mensajes incorrectos y confirmaciones de otra palabra", async () => {
  const invalidMessageController = ARINCSerial.createSerialController({
    serialApi: new FakeSerialApi(() => "ERR FORMAT"),
    secureContext: true,
    ackTimeoutMs: 200,
  });
  await invalidMessageController.connect(115200);
  let formatRejected = false;
  try {
    await invalidMessageController.sendWord("5FFFFDD1");
  } catch (error) {
    formatRejected = error.message.includes("ERR FORMAT");
  }
  assert(formatRejected, "No informó el rechazo del receptor.");
  await invalidMessageController.disconnect();

  const mismatchController = ARINCSerial.createSerialController({
    serialApi: new FakeSerialApi(() => "OK ARINC429:00000000"),
    secureContext: true,
    ackTimeoutMs: 200,
  });
  await mismatchController.connect(115200);
  let mismatchRejected = false;
  try {
    await mismatchController.sendWord("5FFFFDD1");
  } catch (error) {
    mismatchRejected = error.message.includes("no coincide");
  }
  assert(mismatchRejected, "Aceptó una confirmación de una palabra distinta.");
  await mismatchController.disconnect();
});

test("Informa timeout cuando el receptor no responde", async () => {
  const controller = ARINCSerial.createSerialController({
    serialApi: new FakeSerialApi(() => null),
    secureContext: true,
    ackTimeoutMs: 30,
  });
  await controller.connect(115200);

  let timedOut = false;
  try {
    await controller.sendWord("5FFFFDD1");
  } catch (error) {
    timedOut = error.message.includes("No se recibió confirmación");
  }
  assert(timedOut, "No informó la falta de confirmación.");
  await controller.disconnect();
});

test("Detecta una desconexión inesperada del puerto", async () => {
  const serialApi = new FakeSerialApi(simulatedAck);
  const stateChanges = [];
  const controller = ARINCSerial.createSerialController({
    serialApi,
    secureContext: true,
    ackTimeoutMs: 200,
    onState: (state) => stateChanges.push(state),
  });
  await controller.connect(115200);
  serialApi.port.readableController.error(new Error("USB desconectado"));

  for (let attempt = 0; attempt < 20 && controller.getState().connected; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert(!controller.getState().connected, "La desconexión inesperada no cambió el estado.");
  assert(
    stateChanges.some((state) => state.error.includes("Se perdió la conexión serial")),
    "No mostró el motivo de la desconexión inesperada.",
  );
});

test("Valida comandos antes de transmitir", async () => {
  assert(ARINCSerial.parseCommand("ARINC429:5FFFFDD1") === "5FFFFDD1", "No reconoció comando válido.");
  assert(ARINCSerial.parseCommand("ARINC429:5FFFFDD") === null, "Aceptó una palabra corta.");
  assert(ARINCSerial.parseCommand("ARINC429:5FFFFDDZ") === null, "Aceptó un dígito no hexadecimal.");
  assert(ARINCSerial.parseCommand("5FFFFDD1") === null, "Aceptó un comando sin prefijo.");

  const controller = ARINCSerial.createSerialController({
    serialApi: new FakeSerialApi(simulatedAck),
    secureContext: true,
    ackTimeoutMs: 200,
  });
  await controller.connect(115200);
  let invalidHexRejected = false;
  try {
    await controller.sendWord("123");
  } catch {
    invalidHexRejected = true;
  }
  assert(invalidHexRejected, "Intentó enviar una palabra hexadecimal inválida.");
  await controller.disconnect();
});

test("Modo simulado permite probar sin Web Serial y se identifica claramente", async () => {
  const controller = ARINCSerial.createSerialController({
    serialApi: null,
    secureContext: true,
    ackTimeoutMs: 200,
  });

  assert(!controller.isSupported(), "Informó Web Serial disponible sin una API.");
  let physicalConnectRejected = false;
  try {
    await controller.connect(115200);
  } catch {
    physicalConnectRejected = true;
  }
  assert(physicalConnectRejected, "Permitió una conexión física sin API serial.");

  const state = controller.connectSimulated();
  const sent = await controller.sendWord("5FFFFDD1");
  assert(state.connected && state.simulated, "No identificó el modo simulado.");
  assert(sent.simulated, "El envío simulado no quedó identificado como tal.");
  assert(sent.response === "OK ARINC429:5FFFFDD1", "La simulación no confirmó la palabra.");
  await controller.disconnect();
  assert(!controller.getState().connected, "El modo simulado no se desconectó.");
});

async function runTests() {
  let failures = 0;

  for (const item of tests) {
    const row = document.createElement("li");

    try {
      await item.run();
      row.className = "pass";
      row.textContent = `OK · ${item.name}`;
    } catch (error) {
      failures += 1;
      row.className = "fail";
      row.textContent = `FALLO · ${item.name}: ${error.message}`;
    }

    results.append(row);
  }

  summary.textContent =
    failures === 0
      ? `Todas las ${tests.length} pruebas simuladas pasaron.`
      : `${failures} de ${tests.length} pruebas simuladas fallaron.`;
  summary.className = failures === 0 ? "pass" : "fail";
}

runTests();
