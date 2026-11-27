const results = document.querySelector("#test-results");
const summary = document.querySelector("#test-summary");
const tests = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name, run) {
  tests.push({ name, run });
}

const simulatedInstrument = {
  minValue: -100,
  maxValue: 100,
  arincConfig: {
    label: "213",
    sdi: "01",
    format: "BNR",
    resolution: 1,
    ssm: "00",
    unit: "unidades de prueba",
  },
};

test("BNR produce exactamente 32 bits", () => {
  const word = ARINC429.generateWord(simulatedInstrument, -1);
  assert(word.binary.length === 32, "La palabra binaria no tiene 32 bits.");
  assert(/^[01]{32}$/.test(word.binary), "La palabra contiene bits inválidos.");
});

test("Hexadecimal de 8 dígitos corresponde a la palabra binaria", () => {
  const word = ARINC429.generateWord(simulatedInstrument, 7);
  const expectedHex = Number.parseInt(word.binary, 2)
    .toString(16)
    .toUpperCase()
    .padStart(8, "0");
  assert(word.hexadecimal.length === 8, "El hexadecimal no tiene 8 dígitos.");
  assert(word.hexadecimal === expectedHex, "Binario y hexadecimal no coinciden.");
});

test("Label octal invierte bits del byte para transmitir MSB primero", () => {
  const word = ARINC429.generateWord(simulatedInstrument, 0);
  assert(word.label.octal === "213", "El Label de prueba cambió.");
  assert(word.fields.label === "11010001", "El byte del Label no fue invertido.");
  assert(
    word.label.transmittedBits === "10001011",
    "Los bits transmitidos del Label no comienzan por su MSB.",
  );
  assert(
    word.binary.slice(-8) === "11010001",
    "El campo Label no ocupa los bits 1 a 8.",
  );
});

test("Palabra válida tiene paridad impar", () => {
  const word = ARINC429.generateWord(simulatedInstrument, 12);
  const verification = ARINC429.verifyWord(word.binary);
  assert(verification.valid, "El verificador rechazó una palabra válida.");
  assert(verification.onesCount % 2 === 1, "La cantidad total de unos no es impar.");
});

test("Verificador rechaza longitud o paridad incorrectas", () => {
  const word = ARINC429.generateWord(simulatedInstrument, 3);
  const flippedParity = `${word.binary[0] === "1" ? "0" : "1"}${word.binary.slice(1)}`;
  assert(!ARINC429.verifyWord(word.binary.slice(1)).valid, "Aceptó 31 bits.");
  assert(!ARINC429.verifyWord(flippedParity).valid, "Aceptó paridad par.");
});

test("BNR negativo usa complemento a dos de 19 bits", () => {
  const word = ARINC429.generateWord(simulatedInstrument, -1);
  assert(word.rawValue === -1, "El valor BNR bruto no es -1.");
  assert(word.fields.data === "1".repeat(19), "La codificación BNR de -1 es incorrecta.");
});

test("Los límites mínimo y máximo del instrumento son inclusivos", () => {
  const instrument = {
    ...simulatedInstrument,
    minValue: -10,
    maxValue: 10,
  };
  assert(ARINC429.generateWord(instrument, -10).verification.valid, "Rechazó el mínimo.");
  assert(ARINC429.generateWord(instrument, 10).verification.valid, "Rechazó el máximo.");
});

test("Se rechaza un valor fuera de los límites", () => {
  let rejected = false;
  try {
    ARINC429.generateWord(simulatedInstrument, 101);
  } catch {
    rejected = true;
  }
  assert(rejected, "Aceptó un valor fuera del rango del instrumento.");
});

test("BCD de prueba convierte cuatro dígitos empaquetados", () => {
  const instrument = {
    minValue: 0,
    maxValue: 999.9,
    arincConfig: {
      ...simulatedInstrument.arincConfig,
      format: "BCD",
      resolution: 0.1,
    },
  };
  const word = ARINC429.generateWord(instrument, 12.3);
  assert(word.rawValue === 123, "La resolución BCD no produjo 123 cuentas.");
  assert(
    word.fields.data.slice(0, 3) === "000",
    "Los bits reservados 27–29 del perfil BCD no son cero.",
  );
  assert(
    word.fields.data.slice(3) === "0000000100100011",
    "Los dígitos BCD de prueba no corresponden a 0123.",
  );
  assert(word.verification.valid, "La palabra BCD no pasó la paridad impar.");
});

test("El perfil BCD de prueba rechaza números negativos", () => {
  const instrument = {
    minValue: -10,
    maxValue: 10,
    arincConfig: {
      ...simulatedInstrument.arincConfig,
      format: "BCD",
    },
  };
  let rejected = false;
  try {
    ARINC429.generateWord(instrument, -1);
  } catch {
    rejected = true;
  }
  assert(rejected, "Aceptó un BCD negativo en un perfil sin signo.");
});

let failures = 0;

for (const item of tests) {
  const row = document.createElement("li");

  try {
    item.run();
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
