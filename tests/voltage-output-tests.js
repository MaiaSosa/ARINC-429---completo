const results = document.querySelector("#voltage-test-results");
const summary = document.querySelector("#voltage-test-summary");
const tests = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name, run) {
  tests.push({ name, run });
}

const instrument = {
  id: "simulated-instrument",
  name: "Instrumento de prueba",
  minValue: -100,
  maxValue: 100,
  arincConfig: {
    label: "213",
    sdi: "00",
    format: "BNR",
    resolution: 1,
    ssm: "00",
    unit: "unidades simuladas",
  },
};

function shipmentWithValue(value) {
  return {
    id: `shipment-${value}`,
    instrumentId: instrument.id,
    value,
    arinc429: ARINC429.generateWord(instrument, value),
  };
}

test("Escala el mínimo, punto medio y máximo del instrumento", () => {
  assert(
    ARINCVoltageOutput.calculateVoltage(instrument, shipmentWithValue(-100), 0, 5) === 0,
    "El valor mínimo no se mapeó a 0 V.",
  );
  assert(
    ARINCVoltageOutput.calculateVoltage(instrument, shipmentWithValue(0), 0, 5) === 2.5,
    "El punto medio no se mapeó a 2.5 V.",
  );
  assert(
    ARINCVoltageOutput.calculateVoltage(instrument, shipmentWithValue(100), 0, 5) === 5,
    "El valor máximo no se mapeó a 5 V.",
  );
});

test("Respeta un rango configurado y redondea a milivoltios", () => {
  const voltage = ARINCVoltageOutput.calculateVoltage(
    instrument,
    shipmentWithValue(25),
    1,
    3.5,
  );
  assert(voltage === 2.563, `El cálculo esperado era 2.563 V y resultó ${voltage} V.`);
});

test("Rechaza tensiones negativas, mayores que 5 V y rangos invertidos", () => {
  const shipment = shipmentWithValue(0);
  for (const range of [
    [-1, 5],
    [0, 5.1],
    [3, 2],
  ]) {
    let rejected = false;
    try {
      ARINCVoltageOutput.calculateVoltage(instrument, shipment, range[0], range[1]);
    } catch {
      rejected = true;
    }
    assert(rejected, `Aceptó el rango de tensión ${range[0]}–${range[1]} V.`);
  }
});

test("Rechaza envíos fuera de rango o sin palabra ARINC 429 válida", () => {
  let outOfRangeRejected = false;
  try {
    ARINCVoltageOutput.calculateVoltage(
      instrument,
      shipmentWithValue(101),
      0,
      5,
    );
  } catch {
    outOfRangeRejected = true;
  }
  assert(outOfRangeRejected, "Aceptó un valor fuera del rango del instrumento.");

  const invalidWordShipment = shipmentWithValue(0);
  invalidWordShipment.arinc429.binary = `0${invalidWordShipment.arinc429.binary.slice(1)}`;
  let invalidWordRejected = false;
  try {
    ARINCVoltageOutput.calculateVoltage(
      instrument,
      invalidWordShipment,
      0,
      5,
    );
  } catch {
    invalidWordRejected = true;
  }
  assert(invalidWordRejected, "Aceptó una palabra sin paridad válida.");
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
