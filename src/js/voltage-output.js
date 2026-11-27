(function (global) {
  const MAX_SIMULATED_VOLTAGE = 5;

  function isValidShipmentWord(shipment) {
    const word = shipment?.arinc429;

    if (
      !word ||
      typeof word.binary !== "string" ||
      typeof word.hexadecimal !== "string" ||
      !/^[0-9A-F]{8}$/.test(word.hexadecimal)
    ) {
      return false;
    }

    const verification = global.ARINC429.verifyWord(word.binary);
    const expectedHexadecimal = Number.parseInt(word.binary, 2)
      .toString(16)
      .toUpperCase()
      .padStart(8, "0");

    return verification.valid && expectedHexadecimal === word.hexadecimal;
  }

  function calculateVoltage(instrument, shipment, minimumVoltage, maximumVoltage) {
    if (
      !instrument ||
      !Number.isFinite(instrument.minValue) ||
      !Number.isFinite(instrument.maxValue) ||
      instrument.minValue >= instrument.maxValue
    ) {
      throw new Error("El instrumento no tiene un rango de valores válido.");
    }

    if (!shipment || !Number.isFinite(shipment.value)) {
      throw new Error("El envío seleccionado no tiene un valor numérico.");
    }

    if (
      shipment.value < instrument.minValue ||
      shipment.value > instrument.maxValue
    ) {
      throw new Error("El valor del envío está fuera del rango del instrumento.");
    }

    if (!isValidShipmentWord(shipment)) {
      throw new Error("El envío no tiene una palabra ARINC 429 válida.");
    }

    if (
      !Number.isFinite(minimumVoltage) ||
      !Number.isFinite(maximumVoltage) ||
      minimumVoltage < 0 ||
      maximumVoltage > MAX_SIMULATED_VOLTAGE ||
      minimumVoltage >= maximumVoltage
    ) {
      throw new Error(
        `Configurá un rango creciente entre 0 y ${MAX_SIMULATED_VOLTAGE} V.`,
      );
    }

    const ratio =
      (shipment.value - instrument.minValue) /
      (instrument.maxValue - instrument.minValue);
    const voltage =
      minimumVoltage + ratio * (maximumVoltage - minimumVoltage);

    return Number(voltage.toFixed(3));
  }

  function createInterface() {
    const shipmentSelect = document.querySelector("#voltage-shipment");
    const minimumInput = document.querySelector("#voltage-minimum");
    const maximumInput = document.querySelector("#voltage-maximum");
    const instrumentOutput = document.querySelector("#voltage-instrument");
    const valueOutput = document.querySelector("#voltage-value");
    const unitOutput = document.querySelector("#voltage-unit");
    const calculatedOutput = document.querySelector("#voltage-calculated");
    const outputState = document.querySelector("#voltage-output-state");
    const outputMeter = document.querySelector("#voltage-meter");
    const outputFill = document.querySelector("#voltage-meter-fill");
    const minimumError = document.querySelector("#voltage-minimum-error");
    const maximumError = document.querySelector("#voltage-maximum-error");
    const fieldReferences = [
      shipmentSelect,
      minimumInput,
      maximumInput,
      instrumentOutput,
      valueOutput,
      unitOutput,
      calculatedOutput,
      outputState,
      outputMeter,
      outputFill,
      minimumError,
      maximumError,
    ];

    if (fieldReferences.some((element) => !element)) {
      throw new Error("No se encontraron todos los controles de salida de tensión.");
    }

    let instruments = [];
    let shipments = [];

    function setOutputState(message, isError = false) {
      outputState.textContent = message;
      outputState.classList.toggle("is-error", isError);
      outputState.setAttribute("role", isError ? "alert" : "status");
    }

    function clearResults() {
      instrumentOutput.textContent = "—";
      valueOutput.textContent = "—";
      unitOutput.textContent = "—";
      calculatedOutput.textContent = "—";
      outputFill.style.width = "0%";
      outputMeter.setAttribute("aria-valuenow", "0");
    }

    function updateOutput() {
      for (const input of [minimumInput, maximumInput]) {
        input.removeAttribute("aria-invalid");
      }
      minimumError.textContent = "";
      maximumError.textContent = "";

      const shipment = shipments.find(
        (item) => item.id === shipmentSelect.value,
      );

      if (!shipment) {
        clearResults();
        setOutputState(
          shipments.some(isValidShipmentWord)
            ? "Seleccioná un envío para calcular la tensión simulada."
            : "No hay envíos con una palabra ARINC 429 válida. No existe salida física.",
        );
        return;
      }

      let firstInvalidInput = null;

      function invalidate(input, errorElement, message) {
        input.setAttribute("aria-invalid", "true");
        errorElement.textContent = message;
        firstInvalidInput = firstInvalidInput || input;
      }

      const minimumText = minimumInput.value.trim();
      const maximumText = maximumInput.value.trim();
      const minimumVoltage = Number(minimumText);
      const maximumVoltage = Number(maximumText);

      if (!minimumText) {
        invalidate(minimumInput, minimumError, "Ingresá la tensión mínima.");
      } else if (!Number.isFinite(minimumVoltage) || minimumVoltage < 0) {
        invalidate(minimumInput, minimumError, "La tensión mínima debe ser 0 V o mayor.");
      } else if (minimumVoltage > MAX_SIMULATED_VOLTAGE) {
        invalidate(minimumInput, minimumError, "El máximo permitido es 5 V.");
      }

      if (!maximumText) {
        invalidate(maximumInput, maximumError, "Ingresá la tensión máxima.");
      } else if (!Number.isFinite(maximumVoltage) || maximumVoltage < 0) {
        invalidate(maximumInput, maximumError, "La tensión máxima debe ser 0 V o mayor.");
      } else if (maximumVoltage > MAX_SIMULATED_VOLTAGE) {
        invalidate(maximumInput, maximumError, "El máximo permitido es 5 V.");
      }

      if (
        Number.isFinite(minimumVoltage) &&
        Number.isFinite(maximumVoltage) &&
        minimumVoltage >= maximumVoltage
      ) {
        invalidate(
          maximumInput,
          maximumError,
          "La tensión máxima debe ser mayor que la mínima.",
        );
      }

      const instrument = instruments.find(
        (item) => item.id === shipment.instrumentId,
      );

      if (!instrument || firstInvalidInput) {
        clearResults();
        setOutputState(
          instrument
            ? "Corregí el rango de tensión para calcular el valor simulado."
            : "No se encontró el instrumento asociado al envío.",
          !instrument,
        );
        return;
      }

      try {
        const voltage = calculateVoltage(
          instrument,
          shipment,
          minimumVoltage,
          maximumVoltage,
        );
        const unit = shipment.arinc429.unit || instrument.arincConfig.unit;
        const meterPercent = (voltage / MAX_SIMULATED_VOLTAGE) * 100;

        instrumentOutput.textContent = instrument.name;
        valueOutput.textContent = String(shipment.value);
        unitOutput.textContent = unit;
        calculatedOutput.textContent = `${voltage.toFixed(3)} V`;
        outputFill.style.width = `${meterPercent}%`;
        outputMeter.setAttribute("aria-valuenow", voltage.toFixed(3));
        setOutputState(
          "Simulación calculada. No hay una salida eléctrica física ni representa una señal ARINC 429.",
        );
      } catch (error) {
        clearResults();
        setOutputState(error.message, true);
      }
    }

    function setData(nextInstruments, nextShipments) {
      const selectedId = shipmentSelect.value;
      instruments = nextInstruments;
      shipments = nextShipments.filter(isValidShipmentWord);
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = shipments.length
        ? "Seleccioná un envío con palabra válida"
        : "No hay envíos con palabra válida";
      shipmentSelect.replaceChildren(placeholder);

      for (const shipment of shipments) {
        const instrument = instruments.find(
          (item) => item.id === shipment.instrumentId,
        );

        if (!instrument) {
          continue;
        }

        const option = document.createElement("option");
        option.value = shipment.id;
        option.textContent =
          `Envío N.º ${shipment.number} · ${instrument.name} · ` +
          `${shipment.value} ${shipment.arinc429.unit}`;
        shipmentSelect.append(option);
      }

      shipmentSelect.value = shipments.some(
        (shipment) => shipment.id === selectedId,
      )
        ? selectedId
        : "";
      shipmentSelect.disabled = shipmentSelect.options.length <= 1;
      updateOutput();
    }

    shipmentSelect.addEventListener("change", updateOutput);
    minimumInput.addEventListener("input", updateOutput);
    maximumInput.addEventListener("input", updateOutput);
    setData([], []);

    return Object.freeze({ setData });
  }

  global.ARINCVoltageOutput = Object.freeze({
    MAX_SIMULATED_VOLTAGE,
    calculateVoltage,
    createInterface,
    isValidShipmentWord,
  });
})(globalThis);
