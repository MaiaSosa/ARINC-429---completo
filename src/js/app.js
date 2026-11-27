const STORAGE_KEY = "arinc429.instruments.v1";
const SHIPMENTS_STORAGE_KEY = "arinc429.shipments.v1";
const DEFAULT_ARINC_CONFIG = Object.freeze({
  label: "000",
  sdi: "00",
  format: "BNR",
  resolution: 1,
  ssm: "00",
  unit: "unidades simuladas",
});
const arinc429 = window.ARINC429;
const instrumentForm = document.querySelector("#instrument-form");
const instrumentList = document.querySelector("#instrument-list");
const instrumentCount = document.querySelector("#instrument-count");
const appStatus = document.querySelector("#app-status");
const formTitle = document.querySelector("#instrument-form-title");
const submitButton = document.querySelector("#submit-button");
const cancelEditButton = document.querySelector("#cancel-edit");
const nameInput = document.querySelector("#instrument-name");
const minInput = document.querySelector("#instrument-min");
const maxInput = document.querySelector("#instrument-max");
const labelInput = document.querySelector("#instrument-label");
const sdiInput = document.querySelector("#instrument-sdi");
const formatInput = document.querySelector("#instrument-format");
const resolutionInput = document.querySelector("#instrument-resolution");
const ssmInput = document.querySelector("#instrument-ssm");
const unitInput = document.querySelector("#instrument-unit");
const formatHelp = document.querySelector("#format-help");
const shipmentForm = document.querySelector("#shipment-form");
const shipmentList = document.querySelector("#shipment-list");
const shipmentCount = document.querySelector("#shipment-count");
const shipmentStatus = document.querySelector("#shipments-status");
const shipmentFormTitle = document.querySelector("#shipment-form-title");
const shipmentInstrumentSelect = document.querySelector("#shipment-instrument");
const shipmentValueInput = document.querySelector("#shipment-value");
const shipmentRangeMin = document.querySelector("#shipment-range-min");
const shipmentRangeMax = document.querySelector("#shipment-range-max");
const shipmentSubmitButton = document.querySelector("#shipment-submit");
const shipmentCancelEditButton = document.querySelector("#shipment-cancel-edit");
const shipmentInstrumentError = document.querySelector("#shipment-instrument-error");
const shipmentValueError = document.querySelector("#shipment-value-error");
const wordResultPanel = document.querySelector("#word-result-panel");
const wordResultContext = document.querySelector("#word-result-context");
const wordHex = document.querySelector("#word-hex");
const wordBinary = document.querySelector("#word-binary");
const wordLabel = document.querySelector("#word-label");
const wordSdi = document.querySelector("#word-sdi");
const wordData = document.querySelector("#word-data");
const wordSsm = document.querySelector("#word-ssm");
const wordParity = document.querySelector("#word-parity");
const wordValidation = document.querySelector("#word-validation");
const serialConnectionStatus = document.querySelector("#serial-connection-status");
const serialPortLabel = document.querySelector("#serial-port-label");
const serialSupportNote = document.querySelector("#serial-support-note");
const serialBaudRate = document.querySelector("#serial-baud-rate");
const serialConnectButton = document.querySelector("#serial-connect");
const serialDisconnectButton = document.querySelector("#serial-disconnect");
const serialConnectSimulatedButton = document.querySelector("#serial-connect-simulated");
const serialShipmentSelect = document.querySelector("#serial-shipment");
const serialWordPreview = document.querySelector("#serial-word-preview");
const serialSendButton = document.querySelector("#serial-send");
const serialSendStatus = document.querySelector("#serial-send-status");
const fields = [
  { input: nameInput, error: document.querySelector("#name-error") },
  { input: minInput, error: document.querySelector("#min-error") },
  { input: maxInput, error: document.querySelector("#max-error") },
];
const configFields = [
  { input: labelInput, error: document.querySelector("#label-error") },
  { input: sdiInput, error: document.querySelector("#sdi-error") },
  { input: formatInput, error: document.querySelector("#format-error") },
  { input: resolutionInput, error: document.querySelector("#resolution-error") },
  { input: ssmInput, error: document.querySelector("#ssm-error") },
  { input: unitInput, error: document.querySelector("#unit-error") },
];

let instruments = [];
let shipments = [];
let editingInstrumentId = null;
let editingShipmentId = null;
let displayedShipmentId = null;
let nextShipmentNumber = 1;
let storageReady = true;
let shipmentsReady = true;
let legacyConfigMigrated = false;
let serialSending = false;

if (!arinc429) {
  throw new Error("No se cargó el módulo de codificación ARINC 429.");
}

if (!window.ARINCSerial) {
  throw new Error("No se cargó el módulo de comunicación serial.");
}

if (!window.ARINCVoltageOutput) {
  throw new Error("No se cargó el módulo de salida de tensión simulada.");
}

const serialController = window.ARINCSerial.createSerialController({
  onState: renderSerialConnectionState,
});
const voltageOutput = window.ARINCVoltageOutput.createInterface();

function normalizedName(name) {
  return name.trim().toLocaleLowerCase("es");
}

function isValidArincConfig(config) {
  return Boolean(
    config &&
      typeof config.label === "string" &&
      /^[0-3][0-7]{2}$/.test(config.label) &&
      typeof config.sdi === "string" &&
      /^[01]{2}$/.test(config.sdi) &&
      ["BNR", "BCD"].includes(config.format) &&
      Number.isFinite(config.resolution) &&
      config.resolution > 0 &&
      typeof config.ssm === "string" &&
      /^[01]{2}$/.test(config.ssm) &&
      typeof config.unit === "string" &&
      Boolean(config.unit.trim()),
  );
}

function readInstruments() {
  const savedData = localStorage.getItem(STORAGE_KEY);

  if (savedData === null) {
    return [];
  }

  const parsedData = JSON.parse(savedData);

  if (!Array.isArray(parsedData)) {
    throw new Error("Los datos guardados no tienen el formato esperado.");
  }

  const ids = new Set();
  const names = new Set();

  for (const instrument of parsedData) {
    if (
      !instrument ||
      typeof instrument.id !== "string" ||
      typeof instrument.name !== "string" ||
      !instrument.name.trim() ||
      typeof instrument.minValue !== "number" ||
      !Number.isFinite(instrument.minValue) ||
      typeof instrument.maxValue !== "number" ||
      !Number.isFinite(instrument.maxValue) ||
      instrument.minValue >= instrument.maxValue ||
      ids.has(instrument.id) ||
      names.has(normalizedName(instrument.name))
    ) {
      throw new Error("Los datos guardados contienen un instrumento inválido.");
    }

    ids.add(instrument.id);
    names.add(normalizedName(instrument.name));
  }

  return parsedData.map((instrument) => {
    if (!instrument.arincConfig) {
      legacyConfigMigrated = true;
      return {
        ...instrument,
        arincConfig: { ...DEFAULT_ARINC_CONFIG },
      };
    }

    if (!isValidArincConfig(instrument.arincConfig)) {
      throw new Error("Un instrumento tiene una configuración de prueba inválida.");
    }

    return instrument;
  });
}

function isStoredWordValid(word) {
  if (
    !word ||
    typeof word.hexadecimal !== "string" ||
    !/^[0-9A-F]{8}$/.test(word.hexadecimal) ||
    typeof word.binary !== "string" ||
    !word.fields ||
    typeof word.fields.parity !== "string" ||
    typeof word.fields.ssm !== "string" ||
    typeof word.fields.data !== "string" ||
    typeof word.fields.sdi !== "string" ||
    typeof word.fields.label !== "string" ||
    !word.label ||
    typeof word.label.octal !== "string" ||
    typeof word.label.transmittedBits !== "string" ||
    !Number.isFinite(word.rawValue) ||
    !Number.isFinite(word.engineeringValue) ||
    typeof word.unit !== "string" ||
    !Number.isFinite(word.resolution) ||
    word.resolution <= 0 ||
    !["BNR", "BCD"].includes(word.format)
  ) {
    return false;
  }

  const verification = arinc429.verifyWord(word.binary);
  const expectedHex = Number.parseInt(word.binary, 2)
    .toString(16)
    .toUpperCase()
    .padStart(8, "0");

  return (
    verification.valid &&
    word.hexadecimal === expectedHex &&
    word.fields.parity === word.binary[0] &&
    word.fields.ssm === word.binary.slice(1, 3) &&
    word.fields.data === word.binary.slice(3, 22) &&
    word.fields.sdi === word.binary.slice(22, 24) &&
    word.fields.label === word.binary.slice(24) &&
    /^[0-3][0-7]{2}$/.test(word.label.octal) &&
    /^[01]{8}$/.test(word.label.transmittedBits)
  );
}

function readShipments() {
  const savedData = localStorage.getItem(SHIPMENTS_STORAGE_KEY);

  if (savedData === null) {
    return { items: [], nextNumber: 1 };
  }

  const parsedData = JSON.parse(savedData);

  if (
    !parsedData ||
    !Array.isArray(parsedData.items) ||
    !Number.isSafeInteger(parsedData.nextNumber) ||
    parsedData.nextNumber < 1
  ) {
    throw new Error("Los datos guardados no tienen el formato esperado.");
  }

  const ids = new Set();
  const numbers = new Set();
  let highestNumber = 0;

  for (const shipment of parsedData.items) {
    const instrument = instruments.find(
      (item) => item.id === shipment?.instrumentId,
    );

    if (
      !shipment ||
      typeof shipment.id !== "string" ||
      !Number.isSafeInteger(shipment.number) ||
      shipment.number < 1 ||
      typeof shipment.instrumentId !== "string" ||
      !instrument ||
      typeof shipment.value !== "number" ||
      !Number.isFinite(shipment.value) ||
      shipment.value < instrument.minValue ||
      shipment.value > instrument.maxValue ||
      typeof shipment.createdAt !== "string" ||
      !Number.isFinite(Date.parse(shipment.createdAt)) ||
      (shipment.arinc429 !== undefined &&
        !isStoredWordValid(shipment.arinc429)) ||
      ids.has(shipment.id) ||
      numbers.has(shipment.number)
    ) {
      throw new Error("Los datos guardados contienen un envío inválido.");
    }

    ids.add(shipment.id);
    numbers.add(shipment.number);
    highestNumber = Math.max(highestNumber, shipment.number);
  }

  if (parsedData.nextNumber <= highestNumber) {
    throw new Error("El número del próximo envío no es válido.");
  }

  return parsedData;
}

function setStatus(message, isError = false) {
  appStatus.textContent = message;
  appStatus.classList.toggle("is-error", isError);
  appStatus.setAttribute("role", isError ? "alert" : "status");
}

function setShipmentStatus(message, isError = false) {
  shipmentStatus.textContent = message;
  shipmentStatus.classList.toggle("is-error", isError);
  shipmentStatus.setAttribute("role", isError ? "alert" : "status");
}

function clearFieldErrors() {
  for (const { input, error } of [...fields, ...configFields]) {
    input.removeAttribute("aria-invalid");
    error.textContent = "";
  }
}

function setFieldError(input, error, message) {
  input.setAttribute("aria-invalid", "true");
  error.textContent = message;
}

function renderInstruments() {
  instrumentList.replaceChildren();
  instrumentCount.textContent = `${instruments.length} ${
    instruments.length === 1 ? "instrumento" : "instrumentos"
  }`;

  if (instruments.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-row";
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "Todavía no hay instrumentos registrados.";
    row.append(cell);
    instrumentList.append(row);
    return;
  }

  for (const instrument of instruments) {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const minCell = document.createElement("td");
    const maxCell = document.createElement("td");
    const configCell = document.createElement("td");
    const actionsCell = document.createElement("td");

    nameCell.textContent = instrument.name;
    minCell.textContent = String(instrument.minValue);
    maxCell.textContent = String(instrument.maxValue);
    configCell.textContent =
      `Label ${instrument.arincConfig.label} octal · SDI ${instrument.arincConfig.sdi} · ` +
      `${instrument.arincConfig.format} · factor ${instrument.arincConfig.resolution} ${instrument.arincConfig.unit} · ` +
      `SSM ${instrument.arincConfig.ssm}`;

    const editButton = document.createElement("button");
    editButton.className = "row-action";
    editButton.type = "button";
    editButton.dataset.action = "edit";
    editButton.dataset.id = instrument.id;
    editButton.textContent = "Editar";
    editButton.setAttribute("aria-label", `Editar ${instrument.name}`);

    const deleteButton = document.createElement("button");
    deleteButton.className = "row-action row-action-delete";
    deleteButton.type = "button";
    deleteButton.dataset.action = "delete";
    deleteButton.dataset.id = instrument.id;
    deleteButton.textContent = "Eliminar";
    deleteButton.setAttribute("aria-label", `Eliminar ${instrument.name}`);
    deleteButton.disabled = !shipmentsReady;
    deleteButton.title = shipmentsReady
      ? "Eliminar instrumento"
      : "No se puede comprobar si tiene envíos asociados.";

    actionsCell.append(editButton, deleteButton);
    row.append(nameCell, minCell, maxCell, configCell, actionsCell);
    instrumentList.append(row);
  }
}

function saveInstruments(updatedInstruments) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedInstruments));
  } catch (error) {
    console.error("No se pudieron guardar los instrumentos.", error);
    setStatus(
      "No se pudieron guardar los cambios en este navegador. Revisá el almacenamiento disponible.",
      true,
    );
    return false;
  }

  instruments = updatedInstruments;
  renderInstruments();
  renderShipments();
  return true;
}

function resetForm() {
  instrumentForm.reset();
  clearFieldErrors();
  editingInstrumentId = null;
  formTitle.textContent = "Registrar instrumento";
  submitButton.textContent = "Registrar instrumento";
  cancelEditButton.hidden = true;
  updateFormatHelp();
}

function getArincConfigFromForm() {
  return {
    label: labelInput.value.trim(),
    sdi: sdiInput.value,
    format: formatInput.value,
    resolution: Number(resolutionInput.value),
    ssm: ssmInput.value,
    unit: unitInput.value.trim(),
  };
}

function updateFormatHelp() {
  formatHelp.textContent =
    formatInput.value === "BCD"
      ? "Perfil BCD de prueba: 4 dígitos decimales (bits 11–26); bits 27–29 reservados en 0, sin signo."
      : "BNR de prueba: entero con signo en complemento a dos, bits 11–29.";
}

function validateForm(name, minValue, maxValue, config) {
  clearFieldErrors();
  let firstInvalidInput = null;

  function invalidate(input, error, message) {
    setFieldError(input, error, message);
    firstInvalidInput = firstInvalidInput || input;
  }

  if (!name) {
    invalidate(nameInput, fields[0].error, "Ingresá el nombre del instrumento.");
  } else {
    const duplicate = instruments.some(
      (instrument) =>
        normalizedName(instrument.name) === normalizedName(name) &&
        instrument.id !== editingInstrumentId,
    );

    if (duplicate) {
      invalidate(nameInput, fields[0].error, "Ya existe un instrumento con ese nombre.");
    }
  }

  if (minInput.value.trim() === "") {
    invalidate(minInput, fields[1].error, "Ingresá un valor mínimo.");
  } else if (!Number.isFinite(minValue)) {
    invalidate(minInput, fields[1].error, "El valor mínimo debe ser numérico.");
  }

  if (maxInput.value.trim() === "") {
    invalidate(maxInput, fields[2].error, "Ingresá un valor máximo.");
  } else if (!Number.isFinite(maxValue)) {
    invalidate(maxInput, fields[2].error, "El valor máximo debe ser numérico.");
  }

  if (
    Number.isFinite(minValue) &&
    Number.isFinite(maxValue) &&
    minValue >= maxValue
  ) {
    invalidate(
      maxInput,
      fields[2].error,
      "El valor máximo debe ser mayor que el mínimo.",
    );
  }

  if (!/^[0-3][0-7]{2}$/.test(config.label)) {
    invalidate(
      labelInput,
      configFields[0].error,
      "Ingresá un Label octal de tres dígitos entre 000 y 377.",
    );
  }

  if (!/^[01]{2}$/.test(config.sdi)) {
    invalidate(
      sdiInput,
      configFields[1].error,
      "Seleccioná un SDI binario de 2 bits.",
    );
  }

  if (!["BNR", "BCD"].includes(config.format)) {
    invalidate(formatInput, configFields[2].error, "Seleccioná BNR o BCD.");
  }

  if (resolutionInput.value.trim() === "") {
    invalidate(
      resolutionInput,
      configFields[3].error,
      "Ingresá una resolución o factor de conversión.",
    );
  } else if (!Number.isFinite(config.resolution) || config.resolution <= 0) {
    invalidate(
      resolutionInput,
      configFields[3].error,
      "La resolución debe ser un número mayor que cero.",
    );
  }

  if (!/^[01]{2}$/.test(config.ssm)) {
    invalidate(
      ssmInput,
      configFields[4].error,
      "Seleccioná un SSM binario de 2 bits.",
    );
  }

  if (!config.unit) {
    invalidate(unitInput, configFields[5].error, "Ingresá la unidad de medida.");
  }

  if (firstInvalidInput) {
    firstInvalidInput.focus();
    setStatus("Revisá los campos indicados antes de continuar.", true);
    return false;
  }

  return true;
}

instrumentForm.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!storageReady) {
    setStatus("No se puede guardar hasta corregir los datos locales.", true);
    return;
  }

  const name = nameInput.value.trim();
  const minValue = Number(minInput.value);
  const maxValue = Number(maxInput.value);
  const arincConfig = getArincConfigFromForm();

  if (!validateForm(name, minValue, maxValue, arincConfig)) {
    return;
  }

  if (editingInstrumentId) {
    if (!shipmentsReady) {
      setFieldError(
        minInput,
        fields[1].error,
        "No se pueden modificar instrumentos hasta verificar los envíos guardados.",
      );
      setStatus("No se pudieron verificar los envíos guardados.", true);
      return;
    }

    const invalidShipment = shipments.find(
      (shipment) =>
        shipment.instrumentId === editingInstrumentId &&
        (shipment.value < minValue || shipment.value > maxValue),
    );

    if (invalidShipment) {
      const input = invalidShipment.value < minValue ? minInput : maxInput;
      const error = input === minInput ? fields[1].error : fields[2].error;
      setFieldError(
        input,
        error,
        `Los límites deben incluir el valor ${invalidShipment.value} del envío N.º ${invalidShipment.number}.`,
      );
      input.focus();
      setStatus("El cambio dejaría un envío existente fuera de rango.", true);
      return;
    }

    const updatedInstruments = instruments.map((instrument) =>
      instrument.id === editingInstrumentId
        ? { ...instrument, name, minValue, maxValue, arincConfig }
        : instrument,
    );

    if (saveInstruments(updatedInstruments)) {
      resetForm();
      setStatus(`Se modificó el instrumento "${name}" correctamente.`);
    }
    return;
  }

  const newInstrument = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    name,
    minValue,
    maxValue,
    arincConfig,
  };

  if (saveInstruments([...instruments, newInstrument])) {
    resetForm();
    setStatus(`Se registró el instrumento "${name}" correctamente.`);
  }
});

instrumentList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");

  if (!button || !instrumentList.contains(button)) {
    return;
  }

  const instrument = instruments.find((item) => item.id === button.dataset.id);

  if (!instrument) {
    setStatus("No se encontró el instrumento seleccionado. Actualizá la página.", true);
    return;
  }

  if (button.dataset.action === "delete") {
    if (!shipmentsReady) {
      setStatus("No se puede eliminar el instrumento sin verificar los envíos guardados.", true);
      return;
    }

    const associatedShipments = shipments.filter(
      (shipment) => shipment.instrumentId === instrument.id,
    );

    if (associatedShipments.length > 0) {
      setStatus(
        `No se puede eliminar "${instrument.name}": tiene ${associatedShipments.length} ${
          associatedShipments.length === 1 ? "envío asociado" : "envíos asociados"
        }. Eliminá primero esos envíos.`,
        true,
      );
      return;
    }
  }

  if (button.dataset.action === "edit") {
    editingInstrumentId = instrument.id;
    nameInput.value = instrument.name;
    minInput.value = String(instrument.minValue);
    maxInput.value = String(instrument.maxValue);
    labelInput.value = instrument.arincConfig.label;
    sdiInput.value = instrument.arincConfig.sdi;
    formatInput.value = instrument.arincConfig.format;
    resolutionInput.value = String(instrument.arincConfig.resolution);
    ssmInput.value = instrument.arincConfig.ssm;
    unitInput.value = instrument.arincConfig.unit;
    clearFieldErrors();
    updateFormatHelp();
    formTitle.textContent = "Modificar instrumento";
    submitButton.textContent = "Guardar cambios";
    cancelEditButton.hidden = false;
    nameInput.focus();
    setStatus(`Editando el instrumento "${instrument.name}".`);
    return;
  }

  if (button.dataset.action === "delete") {
    const confirmed = window.confirm(
      `¿Querés eliminar el instrumento "${instrument.name}"? Esta acción no se puede deshacer.`,
    );

    if (!confirmed) {
      return;
    }

    const remainingInstruments = instruments.filter(
      (item) => item.id !== instrument.id,
    );

    if (saveInstruments(remainingInstruments)) {
      if (editingInstrumentId === instrument.id) {
        resetForm();
      }
      setStatus(`Se eliminó el instrumento "${instrument.name}" correctamente.`);
    }
  }
});

cancelEditButton.addEventListener("click", () => {
  resetForm();
  setStatus("Se canceló la edición.");
});

for (const { input, error } of fields) {
  input.addEventListener("input", () => {
    if (input.hasAttribute("aria-invalid")) {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
    }
  });
}

for (const { input, error } of configFields) {
  input.addEventListener("input", () => {
    if (input.hasAttribute("aria-invalid")) {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
    }
  });
}

formatInput.addEventListener("change", updateFormatHelp);

function clearShipmentErrors() {
  shipmentInstrumentSelect.removeAttribute("aria-invalid");
  shipmentValueInput.removeAttribute("aria-invalid");
  shipmentInstrumentError.textContent = "";
  shipmentValueError.textContent = "";
}

function updateShipmentRange() {
  const instrument = instruments.find(
    (item) => item.id === shipmentInstrumentSelect.value,
  );
  shipmentRangeMin.textContent = instrument ? String(instrument.minValue) : "—";
  shipmentRangeMax.textContent = instrument ? String(instrument.maxValue) : "—";
}

function isShipmentWordSendable(shipment) {
  if (
    !shipment?.arinc429 ||
    typeof shipment.arinc429.hexadecimal !== "string" ||
    !/^[0-9A-F]{8}$/.test(shipment.arinc429.hexadecimal)
  ) {
    return false;
  }

  const verification = arinc429.verifyWord(shipment.arinc429.binary);
  const expectedHexadecimal = Number.parseInt(shipment.arinc429.binary, 2)
    .toString(16)
    .toUpperCase()
    .padStart(8, "0");

  return verification.valid && expectedHexadecimal === shipment.arinc429.hexadecimal;
}

function updateSerialShipmentOptions() {
  if (!serialShipmentSelect) {
    return;
  }

  const previousSelection = serialShipmentSelect.value;
  const selectableShipments = shipments.filter(isShipmentWordSendable);
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = selectableShipments.length
    ? "Seleccioná un envío con palabra generada"
    : "No hay envíos con una palabra válida";
  serialShipmentSelect.replaceChildren(placeholder);

  for (const shipment of selectableShipments) {
    const instrument = instruments.find(
      (item) => item.id === shipment.instrumentId,
    );
    const option = document.createElement("option");
    option.value = shipment.id;
    option.textContent =
      `Envío N.º ${shipment.number} · ${instrument.name} · 0x${shipment.arinc429.hexadecimal}`;
    serialShipmentSelect.append(option);
  }

  serialShipmentSelect.value = selectableShipments.some(
    (shipment) => shipment.id === previousSelection,
  )
    ? previousSelection
    : "";
  updateSerialSelectionDisplay();
}

function updateSerialSelectionDisplay() {
  const shipment = shipments.find(
    (item) => item.id === serialShipmentSelect.value,
  );
  const state = serialController.getState();
  serialWordPreview.textContent = shipment
    ? window.ARINCSerial.formatCommand(shipment.arinc429.hexadecimal)
        .replace(/\n$/, "\\n")
    : "—";
  serialShipmentSelect.disabled = shipments.length === 0;
  serialSendButton.disabled =
    !state.connected || !shipment || !isShipmentWordSendable(shipment) || serialSending;
}

function renderSerialConnectionState(state = serialController.getState()) {
  serialConnectionStatus.textContent = state.connected
    ? state.simulated
      ? "Conectado · modo simulado"
      : "Conectado · USB serial"
    : state.error
      ? "Desconectado · error de conexión"
      : "Desconectado";
  serialConnectionStatus.classList.toggle("is-error", Boolean(state.error));
  serialConnectionStatus.setAttribute("role", state.error ? "alert" : "status");
  serialPortLabel.textContent = state.portLabel;
  serialConnectButton.disabled =
    state.connected || !serialController.isSupported();
  serialConnectSimulatedButton.disabled = state.connected;
  serialDisconnectButton.disabled = !state.connected;
  serialBaudRate.disabled = state.connected;
  updateSerialSelectionDisplay();
}

function setSerialSendStatus(message, isError = false) {
  serialSendStatus.textContent = message;
  serialSendStatus.classList.toggle("is-error", isError);
  serialSendStatus.setAttribute("role", isError ? "alert" : "status");
}

function initializeSerialControls() {
  serialSupportNote.textContent = serialController.isSupported()
    ? "Web Serial está disponible. Conectar Arduino abrirá el selector de puertos del navegador."
    : "Web Serial no está disponible en este navegador o contexto. Abrí la app desde localhost/HTTPS con Edge o Chrome actualizado, o usá el modo simulado.";

  serialConnectButton.addEventListener("click", async () => {
    serialConnectButton.disabled = true;
    serialConnectionStatus.textContent = "Seleccioná el puerto Arduino en el diálogo del navegador…";
    serialConnectionStatus.classList.remove("is-error");

    try {
      await serialController.connect(Number(serialBaudRate.value));
      setSerialSendStatus(
        "Puerto conectado. Elegí un envío con palabra válida para transmitirla.",
      );
    } catch (error) {
      setSerialSendStatus(error.message, true);
    } finally {
      renderSerialConnectionState();
    }
  });

  serialConnectSimulatedButton.addEventListener("click", () => {
    try {
      serialController.connectSimulated();
      setSerialSendStatus(
        "Modo simulado activo: las confirmaciones son locales y no se envía nada por USB.",
      );
    } catch (error) {
      setSerialSendStatus(error.message, true);
    }
  });

  serialDisconnectButton.addEventListener("click", async () => {
    serialDisconnectButton.disabled = true;

    try {
      await serialController.disconnect();
      setSerialSendStatus("Conexión desconectada.");
    } catch (error) {
      setSerialSendStatus(error.message, true);
    } finally {
      renderSerialConnectionState();
    }
  });

  serialShipmentSelect.addEventListener("change", updateSerialSelectionDisplay);

  serialSendButton.addEventListener("click", async () => {
    const shipment = shipments.find(
      (item) => item.id === serialShipmentSelect.value,
    );

    if (!shipment || !isShipmentWordSendable(shipment)) {
      setSerialSendStatus(
        "Seleccioná un envío que tenga una palabra válida de 32 bits y paridad impar.",
        true,
      );
      updateSerialSelectionDisplay();
      return;
    }

    serialSending = true;
    updateSerialSelectionDisplay();
    setSerialSendStatus(
      serialController.getState().simulated
        ? "Probando el protocolo localmente…"
        : "Enviando la palabra al Arduino y esperando confirmación…",
    );

    try {
      const result = await serialController.sendWord(
        shipment.arinc429.hexadecimal,
      );
      setSerialSendStatus(
        result.simulated
          ? `Confirmación simulada recibida para 0x${result.hexadecimal}. No hubo comunicación USB.`
          : `Arduino confirmó por USB la recepción de 0x${result.hexadecimal}. Esto no valida una señal física ARINC 429.`,
      );
    } catch (error) {
      setSerialSendStatus(error.message, true);
    } finally {
      serialSending = false;
      updateSerialSelectionDisplay();
    }
  });

  renderSerialConnectionState();
}

function renderWordResult(shipment) {
  const instrument = instruments.find(
    (item) => item.id === shipment.instrumentId,
  );
  const word = shipment.arinc429;
  const verification = arinc429.verifyWord(word.binary);
  const groups = [
    { label: "Parity · bit 32", bits: word.fields.parity },
    { label: "SSM · bits 31–30", bits: word.fields.ssm },
    { label: "Data · bits 29–11", bits: word.fields.data },
    { label: "SDI · bits 10–9", bits: word.fields.sdi },
    { label: "Label · bits 8–1", bits: word.fields.label },
  ];

  wordResultContext.textContent =
    `Envío N.º ${shipment.number} · ${instrument.name} · valor ${shipment.value} ${word.unit} · ` +
    "configuración de simulación.";
  wordHex.textContent = `0x${word.hexadecimal}`;
  wordBinary.replaceChildren();

  for (const group of groups) {
    const container = document.createElement("div");
    const label = document.createElement("span");
    const bits = document.createElement("code");
    container.className = "word-bit-field";
    label.textContent = group.label;
    bits.textContent = group.bits;
    container.append(label, bits);
    wordBinary.append(container);
  }

  wordLabel.textContent =
    `${word.label.octal} octal · transmitido MSB primero: ${word.label.transmittedBits}`;
  wordSdi.textContent = word.fields.sdi;
  wordData.textContent =
    `${word.fields.data} · ${word.format}, cuenta ${word.rawValue} · ` +
    `${word.engineeringValue} ${word.unit} (resolución ${word.resolution})`;
  wordSsm.textContent = `${word.fields.ssm} · campo crudo de prueba, sin interpretación`;
  wordParity.textContent =
    `${word.fields.parity} · ${verification.onesCount} unos en total (${verification.oddParity ? "impar" : "par"})`;
  wordValidation.textContent = verification.valid
    ? "Validación correcta: 32 bits exactos y paridad impar."
    : "Validación fallida: revise la longitud de 32 bits y la paridad impar.";
  wordValidation.classList.toggle("is-error", !verification.valid);
  wordResultPanel.hidden = false;
  displayedShipmentId = shipment.id;
}

function hideWordResult() {
  wordResultPanel.hidden = true;
  displayedShipmentId = null;
}

function renderShipments() {
  voltageOutput.setData(instruments, shipments);
  updateSerialShipmentOptions();
  const previousSelection = shipmentInstrumentSelect.value;
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = instruments.length
    ? "Seleccioná un instrumento"
    : "Primero registrá un instrumento";
  shipmentInstrumentSelect.replaceChildren(placeholder);

  for (const instrument of instruments) {
    const option = document.createElement("option");
    option.value = instrument.id;
    option.textContent = instrument.name;
    shipmentInstrumentSelect.append(option);
  }

  shipmentInstrumentSelect.value = instruments.some(
    (instrument) => instrument.id === previousSelection,
  )
    ? previousSelection
    : "";
  updateShipmentRange();

  const formAvailable = storageReady && shipmentsReady && instruments.length > 0;
  shipmentInstrumentSelect.disabled = !formAvailable;
  shipmentValueInput.disabled = !formAvailable;
  shipmentSubmitButton.disabled = !formAvailable;
  shipmentCancelEditButton.disabled = !formAvailable;
  shipmentCount.textContent = shipmentsReady
    ? `${shipments.length} ${shipments.length === 1 ? "envío" : "envíos"}`
    : "No disponible";
  shipmentList.replaceChildren();

  if (!shipmentsReady) {
    const row = document.createElement("tr");
    row.className = "empty-row";
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = "No se pueden mostrar los envíos guardados.";
    row.append(cell);
    shipmentList.append(row);
    return;
  }

  if (shipments.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-row";
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = "Todavía no hay envíos registrados.";
    row.append(cell);
    shipmentList.append(row);
    return;
  }

  for (const shipment of shipments) {
    const instrument = instruments.find(
      (item) => item.id === shipment.instrumentId,
    );
    const row = document.createElement("tr");
    const numberCell = document.createElement("td");
    const instrumentCell = document.createElement("td");
    const valueCell = document.createElement("td");
    const dateCell = document.createElement("td");
    const wordCell = document.createElement("td");
    const actionsCell = document.createElement("td");

    numberCell.textContent = String(shipment.number);
    instrumentCell.textContent = instrument.name;
    valueCell.textContent = String(shipment.value);
    dateCell.className = "date-cell";
    dateCell.textContent = new Intl.DateTimeFormat("es-AR", {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(shipment.createdAt));

    if (shipment.arinc429) {
      const wordButton = document.createElement("button");
      wordButton.className = "row-action";
      wordButton.type = "button";
      wordButton.dataset.action = "view-word";
      wordButton.dataset.id = shipment.id;
      wordButton.textContent = "Ver palabra";
      wordButton.setAttribute(
        "aria-label",
        `Ver palabra ARINC 429 del envío N.º ${shipment.number}`,
      );
      wordCell.append(wordButton);
    } else {
      wordCell.textContent = "Pendiente";
      wordCell.title = "Registro anterior a la generación de palabras.";
    }

    const editButton = document.createElement("button");
    editButton.className = "row-action";
    editButton.type = "button";
    editButton.dataset.action = "edit";
    editButton.dataset.id = shipment.id;
    editButton.textContent = "Editar";
    editButton.setAttribute("aria-label", `Editar envío N.º ${shipment.number}`);

    const deleteButton = document.createElement("button");
    deleteButton.className = "row-action row-action-delete";
    deleteButton.type = "button";
    deleteButton.dataset.action = "delete";
    deleteButton.dataset.id = shipment.id;
    deleteButton.textContent = "Eliminar";
    deleteButton.setAttribute("aria-label", `Eliminar envío N.º ${shipment.number}`);

    actionsCell.append(editButton, deleteButton);
    row.append(
      numberCell,
      instrumentCell,
      valueCell,
      dateCell,
      wordCell,
      actionsCell,
    );
    shipmentList.append(row);
  }

  if (displayedShipmentId) {
    const displayedShipment = shipments.find(
      (shipment) => shipment.id === displayedShipmentId,
    );

    if (displayedShipment?.arinc429) {
      renderWordResult(displayedShipment);
    } else {
      hideWordResult();
    }
  }
}

function saveShipments(updatedShipments, updatedNextNumber) {
  try {
    localStorage.setItem(
      SHIPMENTS_STORAGE_KEY,
      JSON.stringify({
        nextNumber: updatedNextNumber,
        items: updatedShipments,
      }),
    );
  } catch (error) {
    console.error("No se pudieron guardar los envíos.", error);
    setShipmentStatus(
      "No se pudieron guardar los cambios en este navegador. Revisá el almacenamiento disponible.",
      true,
    );
    return false;
  }

  shipments = updatedShipments;
  nextShipmentNumber = updatedNextNumber;
  renderShipments();
  return true;
}

function resetShipmentForm() {
  shipmentForm.reset();
  clearShipmentErrors();
  editingShipmentId = null;
  shipmentFormTitle.textContent = "Crear envío";
  shipmentSubmitButton.textContent = "Registrar envío";
  shipmentCancelEditButton.hidden = true;
  updateShipmentRange();
}

function validateShipmentForm() {
  clearShipmentErrors();
  let firstInvalidInput = null;
  const instrument = instruments.find(
    (item) => item.id === shipmentInstrumentSelect.value,
  );
  const value = Number(shipmentValueInput.value);

  if (!instrument) {
    shipmentInstrumentSelect.setAttribute("aria-invalid", "true");
    shipmentInstrumentError.textContent =
      "Seleccioná un instrumento registrado.";
    firstInvalidInput = shipmentInstrumentSelect;
  }

  if (shipmentValueInput.value.trim() === "") {
    shipmentValueInput.setAttribute("aria-invalid", "true");
    shipmentValueError.textContent = "Ingresá el valor del envío.";
    firstInvalidInput = firstInvalidInput || shipmentValueInput;
  } else if (!Number.isFinite(value)) {
    shipmentValueInput.setAttribute("aria-invalid", "true");
    shipmentValueError.textContent = "El valor debe ser numérico.";
    firstInvalidInput = firstInvalidInput || shipmentValueInput;
  } else if (
    instrument &&
    (value < instrument.minValue || value > instrument.maxValue)
  ) {
    shipmentValueInput.setAttribute("aria-invalid", "true");
    shipmentValueError.textContent =
      `El valor debe estar entre ${instrument.minValue} y ${instrument.maxValue}.`;
    firstInvalidInput = firstInvalidInput || shipmentValueInput;
  }

  if (firstInvalidInput) {
    firstInvalidInput.focus();
    setShipmentStatus("Revisá los datos del envío antes de continuar.", true);
    return null;
  }

  return { instrument, value };
}

shipmentInstrumentSelect.addEventListener("change", () => {
  clearShipmentErrors();
  updateShipmentRange();
});

shipmentForm.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!storageReady || !shipmentsReady) {
    setShipmentStatus(
      "No se pueden guardar envíos hasta verificar los datos locales.",
      true,
    );
    return;
  }

  const formData = validateShipmentForm();

  if (!formData) {
    return;
  }

  let generatedWord;

  try {
    generatedWord = arinc429.generateWord(
      formData.instrument,
      formData.value,
    );
  } catch (error) {
    shipmentValueInput.setAttribute("aria-invalid", "true");
    shipmentValueError.textContent = error.message;
    shipmentValueInput.focus();
    setShipmentStatus(error.message, true);
    return;
  }

  if (editingShipmentId) {
    const updatedShipments = shipments.map((shipment) =>
      shipment.id === editingShipmentId
        ? {
            ...shipment,
            instrumentId: formData.instrument.id,
            value: formData.value,
            arinc429: generatedWord,
          }
        : shipment,
    );

    const shipmentNumber = shipments.find(
      (shipment) => shipment.id === editingShipmentId,
    ).number;

    if (saveShipments(updatedShipments, nextShipmentNumber)) {
      const updatedShipment = updatedShipments.find(
        (shipment) => shipment.id === editingShipmentId,
      );
      resetShipmentForm();
      setShipmentStatus(`Se modificó el envío N.º ${shipmentNumber} correctamente.`);
      renderWordResult(updatedShipment);
    }
    return;
  }

  const shipment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    number: nextShipmentNumber,
    instrumentId: formData.instrument.id,
    value: formData.value,
    createdAt: new Date().toISOString(),
    arinc429: generatedWord,
  };

  if (saveShipments([...shipments, shipment], nextShipmentNumber + 1)) {
    resetShipmentForm();
    setShipmentStatus(`Se registró el envío N.º ${shipment.number} correctamente.`);
    renderWordResult(shipment);
  }
});

shipmentList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");

  if (!button || !shipmentList.contains(button)) {
    return;
  }

  const shipment = shipments.find((item) => item.id === button.dataset.id);

  if (!shipment) {
    setShipmentStatus("No se encontró el envío seleccionado. Actualizá la página.", true);
    return;
  }

  if (button.dataset.action === "view-word") {
    if (!shipment.arinc429) {
      setShipmentStatus(
        "Este envío es anterior a la generación de palabras. Editalo y guardalo para generarla.",
        true,
      );
      return;
    }

    renderWordResult(shipment);
    return;
  }

  if (button.dataset.action === "edit") {
    editingShipmentId = shipment.id;
    shipmentInstrumentSelect.value = shipment.instrumentId;
    shipmentValueInput.value = String(shipment.value);
    clearShipmentErrors();
    updateShipmentRange();
    shipmentFormTitle.textContent = `Modificar envío N.º ${shipment.number}`;
    shipmentSubmitButton.textContent = "Guardar cambios";
    shipmentCancelEditButton.hidden = false;
    shipmentInstrumentSelect.focus();
    setShipmentStatus(`Editando el envío N.º ${shipment.number}.`);
    return;
  }

  if (button.dataset.action === "delete") {
    const confirmed = window.confirm(
      `¿Querés eliminar el envío N.º ${shipment.number}? Esta acción no se puede deshacer.`,
    );

    if (!confirmed) {
      return;
    }

    const remainingShipments = shipments.filter(
      (item) => item.id !== shipment.id,
    );

    if (saveShipments(remainingShipments, nextShipmentNumber)) {
      if (editingShipmentId === shipment.id) {
        resetShipmentForm();
      }
      if (displayedShipmentId === shipment.id) {
        hideWordResult();
      }
      setShipmentStatus(`Se eliminó el envío N.º ${shipment.number} correctamente.`);
    }
  }
});

shipmentCancelEditButton.addEventListener("click", () => {
  resetShipmentForm();
  setShipmentStatus("Se canceló la edición del envío.");
});

shipmentValueInput.addEventListener("input", () => {
  if (shipmentValueInput.hasAttribute("aria-invalid")) {
    shipmentValueInput.removeAttribute("aria-invalid");
    shipmentValueError.textContent = "";
  }
});

try {
  instruments = readInstruments();
} catch (error) {
  storageReady = false;
  console.error("No se pudieron cargar los instrumentos guardados.", error);
}

if (storageReady && legacyConfigMigrated) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(instruments));
  } catch (error) {
    storageReady = false;
    console.error("No se pudo guardar la configuración de prueba migrada.", error);
  }
}

try {
  const savedShipments = readShipments();
  shipments = savedShipments.items;
  nextShipmentNumber = savedShipments.nextNumber;
} catch (error) {
  shipmentsReady = false;
  console.error("No se pudieron cargar los envíos guardados.", error);
}

updateFormatHelp();
renderInstruments();
renderShipments();

if (storageReady) {
  setStatus(
    legacyConfigMigrated
      ? "Se añadió configuración DE PRUEBA a instrumentos anteriores. Revisá sus campos antes de generar palabras."
      : instruments.length
      ? `Se cargaron ${instruments.length} ${
          instruments.length === 1 ? "instrumento guardado" : "instrumentos guardados"
        } en este navegador.`
      : "No hay instrumentos guardados todavía.",
  );
} else {
  instrumentForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = true;
  });
  setStatus(
    "No se pudieron cargar los instrumentos guardados. Los controles quedaron deshabilitados para proteger los datos existentes.",
    true,
  );
}

if (shipmentsReady) {
  const shipmentsWithoutWord = shipments.filter(
    (shipment) => !shipment.arinc429,
  ).length;
  setShipmentStatus(
    shipments.length
      ? `Se cargaron ${shipments.length} ${
          shipments.length === 1 ? "envío guardado" : "envíos guardados"
        } en este navegador.${
          shipmentsWithoutWord
            ? ` ${shipmentsWithoutWord} registro(s) anterior(es) todavía no tiene(n) palabra; editá y guardá para generarla.`
            : ""
        }`
      : "No hay envíos guardados todavía.",
  );
} else {
  setShipmentStatus(
    "No se pudieron cargar los envíos guardados. Los controles quedaron deshabilitados para proteger los datos existentes.",
    true,
  );
}

const latestGeneratedShipment = [...shipments]
  .reverse()
  .find((shipment) => shipment.arinc429);

if (latestGeneratedShipment && shipmentsReady) {
  renderWordResult(latestGeneratedShipment);
}

initializeSerialControls();
