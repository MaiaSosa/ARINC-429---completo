(function (global) {
  const WORD_BITS = 32;
  const DATA_BITS = 19;
  const BNR_MIN = -(2 ** (DATA_BITS - 1));
  const BNR_MAX = 2 ** (DATA_BITS - 1) - 1;
  const MAX_BCD_VALUE = 9999;

  function reverseBits(value, width) {
    let reversed = 0;

    for (let bit = 0; bit < width; bit += 1) {
      reversed = reversed * 2 + (value % 2);
      value = Math.floor(value / 2);
    }

    return reversed;
  }

  function countOnes(value) {
    let count = 0;

    while (value > 0) {
      count += value % 2;
      value = Math.floor(value / 2);
    }

    return count;
  }

  function verifyWord(binary) {
    const isBinaryString = typeof binary === "string" && /^[01]+$/.test(binary);
    const lengthValid = isBinaryString && binary.length === WORD_BITS;
    const onesCount = isBinaryString
      ? [...binary].filter((bit) => bit === "1").length
      : 0;
    const oddParity = lengthValid && onesCount % 2 === 1;

    return {
      valid: lengthValid && oddParity,
      lengthValid,
      oddParity,
      bitLength: isBinaryString ? binary.length : 0,
      onesCount,
    };
  }

  function convertData(format, value, resolution) {
    const scaledValue = value / resolution;
    const rawValue = Math.round(scaledValue);
    const tolerance = 1e-9 * Math.max(1, Math.abs(scaledValue));

    if (
      !Number.isFinite(scaledValue) ||
      Math.abs(scaledValue - rawValue) > tolerance
    ) {
      throw new Error(
        `El valor debe coincidir con múltiplos de la resolución ${resolution}.`,
      );
    }

    if (format === "BNR") {
      if (rawValue < BNR_MIN || rawValue > BNR_MAX) {
        throw new Error(
          `El valor convertido excede el rango BNR de ${BNR_MIN} a ${BNR_MAX}.`,
        );
      }

      const encodedValue =
        rawValue < 0 ? 2 ** DATA_BITS + rawValue : rawValue;

      return {
        rawValue,
        encodedValue,
        engineeringValue: rawValue * resolution,
      };
    }

    if (format === "BCD") {
      if (rawValue < 0 || rawValue > MAX_BCD_VALUE) {
        throw new Error(
          `El perfil BCD simulado admite valores enteros de 0 a ${MAX_BCD_VALUE}.`,
        );
      }

      let remainingValue = rawValue;
      let encodedValue = 0;

      // This is a declared four-digit simulation profile, not a Label-specific BCD layout.
      for (let digit = 0; digit < 4; digit += 1) {
        const decimalDigit = remainingValue % 10;
        encodedValue += decimalDigit * 2 ** (digit * 4);
        remainingValue = Math.floor(remainingValue / 10);
      }

      return {
        rawValue,
        encodedValue,
        engineeringValue: rawValue * resolution,
      };
    }

    throw new Error("El formato debe ser BNR o BCD.");
  }

  function generateWord(instrument, value) {
    if (
      !instrument ||
      !Number.isFinite(instrument.minValue) ||
      !Number.isFinite(instrument.maxValue) ||
      instrument.minValue >= instrument.maxValue
    ) {
      throw new Error("El instrumento no tiene límites numéricos válidos.");
    }

    if (!Number.isFinite(value)) {
      throw new Error("El valor del envío debe ser numérico.");
    }

    if (value < instrument.minValue || value > instrument.maxValue) {
      throw new Error(
        `El valor debe estar entre ${instrument.minValue} y ${instrument.maxValue}.`,
      );
    }

    const config = instrument.arincConfig;

    if (
      !config ||
      typeof config.label !== "string" ||
      !/^[0-3][0-7]{2}$/.test(config.label) ||
      typeof config.sdi !== "string" ||
      !/^[01]{2}$/.test(config.sdi) ||
      typeof config.ssm !== "string" ||
      !/^[01]{2}$/.test(config.ssm) ||
      !["BNR", "BCD"].includes(config.format) ||
      !Number.isFinite(config.resolution) ||
      config.resolution <= 0 ||
      typeof config.unit !== "string" ||
      !config.unit.trim()
    ) {
      throw new Error("La configuración ARINC 429 de prueba no es válida.");
    }

    const convertedData = convertData(
      config.format,
      value,
      config.resolution,
    );
    const labelValue = Number.parseInt(config.label, 8);
    // The octal Label is MSB-first; reverse its byte for the conventional word integer.
    const labelFieldValue = reverseBits(labelValue, 8);
    const sdiValue = Number.parseInt(config.sdi, 2);
    const ssmValue = Number.parseInt(config.ssm, 2);

    // The integer stores bit 1 in its least-significant position.
    const wordWithoutParity =
      labelFieldValue +
      sdiValue * 2 ** 8 +
      convertedData.encodedValue * 2 ** 10 +
      ssmValue * 2 ** 29;
    const onesBeforeParity = countOnes(wordWithoutParity);
    const parityBit = onesBeforeParity % 2 === 0 ? 1 : 0;
    const wordValue = wordWithoutParity + parityBit * 2 ** 31;
    const binary = wordValue.toString(2).padStart(WORD_BITS, "0");
    const verification = verifyWord(binary);

    if (!verification.valid) {
      throw new Error("La palabra generada no pasó la verificación de paridad impar.");
    }

    const labelFieldBits = labelFieldValue.toString(2).padStart(8, "0");
    const dataBits = convertedData.encodedValue.toString(2).padStart(DATA_BITS, "0");
    const transmittedBits = Array.from({ length: WORD_BITS }, (_, index) =>
      String(Math.floor(wordValue / 2 ** index) % 2),
    ).join("");

    return {
      binary,
      hexadecimal: wordValue.toString(16).toUpperCase().padStart(8, "0"),
      transmissionBits: transmittedBits,
      fields: {
        parity: String(parityBit),
        ssm: config.ssm,
        data: dataBits,
        sdi: config.sdi,
        label: labelFieldBits,
      },
      label: {
        octal: config.label,
        transmittedBits: transmittedBits.slice(0, 8),
      },
      format: config.format,
      rawValue: convertedData.rawValue,
      engineeringValue: convertedData.engineeringValue,
      unit: config.unit.trim(),
      resolution: config.resolution,
      verification,
    };
  }

  global.ARINC429 = Object.freeze({
    generateWord,
    verifyWord,
  });
})(globalThis);
