(function (global) {
  const COMMAND_PREFIX = "ARINC429:";
  const ACK_PREFIX = "OK ARINC429:";
  const DEFAULT_ACK_TIMEOUT_MS = 5000;

  function formatCommand(hexadecimal) {
    if (typeof hexadecimal !== "string" || !/^[0-9A-Fa-f]{8}$/.test(hexadecimal)) {
      throw new Error("La palabra debe contener exactamente 8 dígitos hexadecimales.");
    }

    return `${COMMAND_PREFIX}${hexadecimal.toUpperCase()}\n`;
  }

  function parseCommand(line) {
    if (typeof line !== "string") {
      return null;
    }

    const match = /^ARINC429:([0-9A-F]{8})$/i.exec(line);
    return match ? match[1].toUpperCase() : null;
  }

  function parseResponse(line, expectedHexadecimal) {
    const errorMatch = /^ERR ([A-Z_]+)$/.exec(line);

    if (errorMatch) {
      throw new Error(`El Arduino rechazó el mensaje: ${line}.`);
    }

    const match = /^OK ARINC429:([0-9A-F]{8})$/.exec(line);

    if (!match) {
      throw new Error(`Respuesta serial inesperada: "${line}".`);
    }

    if (match[1] !== expectedHexadecimal) {
      throw new Error(
        `La confirmación no coincide: se envió ${expectedHexadecimal} y se recibió ${match[1]}.`,
      );
    }

    return match[1];
  }

  function createSerialController(options = {}) {
    const serialApi =
      options.serialApi === undefined ? global.navigator?.serial : options.serialApi;
    const ackTimeoutMs = options.ackTimeoutMs || DEFAULT_ACK_TIMEOUT_MS;
    const onState = options.onState || function () {};
    const secureContext =
      options.secureContext === undefined
        ? Boolean(global.isSecureContext)
        : Boolean(options.secureContext);

    let port = null;
    let reader = null;
    let readerTask = null;
    let simulated = false;
    let sendInProgress = false;
    let lineBuffer = "";
    let queuedLines = [];
    let pendingResponse = null;

    function isConnected() {
      return Boolean(port || simulated);
    }

    function getPortLabel(selectedPort) {
      if (!selectedPort || typeof selectedPort.getInfo !== "function") {
        return "Puerto USB seleccionado (identificación no disponible)";
      }

      const info = selectedPort.getInfo();
      const ids = [];

      if (Number.isInteger(info.usbVendorId)) {
        ids.push(`VID ${info.usbVendorId.toString(16).toUpperCase().padStart(4, "0")}`);
      }

      if (Number.isInteger(info.usbProductId)) {
        ids.push(`PID ${info.usbProductId.toString(16).toUpperCase().padStart(4, "0")}`);
      }

      return ids.length
        ? `USB · ${ids.join(" · ")}`
        : "Puerto USB seleccionado (identificación no disponible)";
    }

    function getState(error = "") {
      return {
        connected: isConnected(),
        simulated,
        portLabel: simulated
          ? "Sin puerto USB · modo simulado"
          : port
            ? getPortLabel(port)
            : "Ningún puerto seleccionado",
        error,
      };
    }

    function notifyState(error = "") {
      onState(getState(error));
    }

    function rejectPendingResponse(error) {
      if (!pendingResponse) {
        return;
      }

      const pending = pendingResponse;
      pendingResponse = null;
      global.clearTimeout(pending.timeoutId);
      pending.reject(error);
    }

    function receiveLine(line) {
      const normalizedLine = line.replace(/\r$/, "");

      if (/^RX ARINC429:[0-9A-F]{8}$/.test(normalizedLine)) {
        return;
      }

      if (pendingResponse) {
        const pending = pendingResponse;
        pendingResponse = null;
        global.clearTimeout(pending.timeoutId);
        pending.resolve(normalizedLine);
      } else if (normalizedLine) {
        if (queuedLines.length >= 8) {
          queuedLines.shift();
        }
        queuedLines.push(normalizedLine);
      }
    }

    function waitForResponse() {
      if (queuedLines.length) {
        return Promise.resolve(queuedLines.shift());
      }

      return new Promise((resolve, reject) => {
        const timeoutId = global.setTimeout(() => {
          if (pendingResponse?.timeoutId === timeoutId) {
            pendingResponse = null;
            reject(new Error("No se recibió confirmación del Arduino dentro del tiempo esperado."));
          }
        }, ackTimeoutMs);

        pendingResponse = { resolve, reject, timeoutId };
      });
    }

    async function readResponses(activePort, activeReader) {
      const decoder = new TextDecoder();
      let unexpectedEnd = false;
      let readError = null;

      try {
        while (true) {
          const { value, done } = await activeReader.read();

          if (done) {
            unexpectedEnd = true;
            break;
          }

          lineBuffer += decoder.decode(value, { stream: true });

          let newlineIndex = lineBuffer.indexOf("\n");
          while (newlineIndex !== -1) {
            const line = lineBuffer.slice(0, newlineIndex);
            lineBuffer = lineBuffer.slice(newlineIndex + 1);
            receiveLine(line);
            newlineIndex = lineBuffer.indexOf("\n");
          }

          if (lineBuffer.length > 128) {
            lineBuffer = "";
            receiveLine("ERR LINE_TOO_LONG");
          }
        }
      } catch (error) {
        readError = error;
      } finally {
        try {
          activeReader.releaseLock();
        } catch (error) {
          console.error("No se pudo liberar el lector serial.", error);
        }

        if (reader === activeReader) {
          reader = null;
        }
      }

      if (port === activePort) {
        const reason = readError
          ? `Se perdió la conexión serial: ${readError.message}`
          : unexpectedEnd
            ? "El puerto serial se desconectó."
            : "La conexión serial se cerró inesperadamente.";
        port = null;
        rejectPendingResponse(new Error(reason));
        notifyState(reason);

        try {
          await activePort.close();
        } catch (error) {
          console.error("No se pudo cerrar el puerto serial desconectado.", error);
        }
      }
    }

    function isSupported() {
      return Boolean(
        secureContext &&
          serialApi &&
          typeof serialApi.requestPort === "function",
      );
    }

    async function connect(baudRate) {
      if (isConnected()) {
        throw new Error("Ya hay una conexión serial activa. Desconectala antes de cambiar de modo.");
      }

      if (!isSupported()) {
        throw new Error(
          "Web Serial no está disponible. Usá un navegador compatible y abrí la aplicación desde localhost o HTTPS.",
        );
      }

      if (!Number.isSafeInteger(baudRate) || baudRate < 300 || baudRate > 2000000) {
        throw new Error("La velocidad serial seleccionada no es válida.");
      }

      let selectedPort = null;
      let portOpened = false;

      try {
        selectedPort = await serialApi.requestPort();
        await selectedPort.open({ baudRate });
        portOpened = true;

        if (!selectedPort.readable || !selectedPort.writable) {
          await selectedPort.close();
          portOpened = false;
          throw new Error("El puerto seleccionado no permite lectura y escritura serial.");
        }

        const selectedReader = selectedPort.readable.getReader();
        port = selectedPort;
        simulated = false;
        lineBuffer = "";
        queuedLines = [];
        reader = selectedReader;
        const activeReader = reader;
        readerTask = readResponses(selectedPort, activeReader);
        notifyState();
        return getState();
      } catch (error) {
        if (portOpened && selectedPort && port !== selectedPort) {
          try {
            await selectedPort.close();
          } catch (closeError) {
            console.error("No se pudo cerrar el puerto tras fallar la conexión.", closeError);
          }
        }
        notifyState(error.message);
        throw error;
      }
    }

    function connectSimulated() {
      if (isConnected()) {
        throw new Error("Desconectá la conexión actual antes de iniciar la simulación.");
      }

      port = null;
      simulated = true;
      lineBuffer = "";
      queuedLines = [];
      notifyState();
      return getState();
    }

    async function disconnect() {
      if (simulated) {
        simulated = false;
        notifyState();
        return;
      }

      const activePort = port;

      if (!activePort) {
        notifyState();
        return;
      }

      port = null;
      rejectPendingResponse(new Error("La conexión se cerró antes de recibir confirmación."));
      const activeReader = reader;
      const activeReaderTask = readerTask;
      reader = null;
      readerTask = null;
      lineBuffer = "";
      queuedLines = [];

      if (activeReader) {
        try {
          await activeReader.cancel();
        } catch (error) {
          console.error("No se pudo cancelar la lectura serial.", error);
        }
      }

      if (activeReaderTask) {
        await activeReaderTask;
      }

      try {
        await activePort.close();
      } catch (error) {
        notifyState(`No se pudo cerrar correctamente el puerto: ${error.message}`);
        throw error;
      }

      notifyState();
    }

    async function sendWord(hexadecimal) {
      if (!isConnected()) {
        throw new Error("Conectá el Arduino antes de enviar una palabra.");
      }

      if (sendInProgress) {
        throw new Error("Ya hay un envío serial en curso.");
      }

      const command = formatCommand(hexadecimal);
      const normalizedHexadecimal = hexadecimal.toUpperCase();
      sendInProgress = true;

      try {
        if (simulated) {
          const parsedHexadecimal = parseCommand(command.trim());

          if (!parsedHexadecimal) {
            throw new Error("El mensaje simulado no cumple el protocolo serial.");
          }

          const response = `${ACK_PREFIX}${parsedHexadecimal}`;
          parseResponse(response, normalizedHexadecimal);
          return {
            command,
            response,
            hexadecimal: parsedHexadecimal,
            simulated: true,
          };
        }

        const activePort = port;
        queuedLines = [];
        const responsePromise = waitForResponse();
        let writer = null;

        try {
          writer = activePort.writable.getWriter();
          await writer.write(new TextEncoder().encode(command));
        } catch (error) {
          rejectPendingResponse(error);
          throw new Error(`No se pudo escribir en el puerto serial: ${error.message}`);
        } finally {
          if (writer) {
            writer.releaseLock();
          }
        }

        const response = await responsePromise;
        const confirmedHexadecimal = parseResponse(response, normalizedHexadecimal);

        return {
          command,
          response,
          hexadecimal: confirmedHexadecimal,
          simulated: false,
        };
      } finally {
        sendInProgress = false;
      }
    }

    return Object.freeze({
      connect,
      connectSimulated,
      disconnect,
      sendWord,
      getState,
      isSupported,
    });
  }

  global.ARINCSerial = Object.freeze({
    createSerialController,
    formatCommand,
    parseCommand,
    parseResponse,
  });
})(globalThis);
