#include <ctype.h>
#include <string.h>

const unsigned long SERIAL_BAUD_RATE = 115200;
const size_t MESSAGE_BUFFER_SIZE = 32;

char messageBuffer[MESSAGE_BUFFER_SIZE];
size_t messageLength = 0;
bool messageTooLong = false;
bool messageInvalid = false;
bool carriageReturnSeen = false;

bool isHexadecimal(char value) {
  return isxdigit(static_cast<unsigned char>(value)) != 0;
}

void rejectMessage(const __FlashStringHelper *reason) {
  Serial.print(F("ERR "));
  Serial.println(reason);
}

void processMessage() {
  if (messageTooLong || messageInvalid || messageLength != 17) {
    rejectMessage(F("FORMAT"));
    return;
  }

  messageBuffer[messageLength] = '\0';

  if (strncmp(messageBuffer, "ARINC429:", 9) != 0) {
    rejectMessage(F("FORMAT"));
    return;
  }

  for (size_t index = 9; index < 17; index += 1) {
    if (!isHexadecimal(messageBuffer[index])) {
      rejectMessage(F("FORMAT"));
      return;
    }

    messageBuffer[index] = static_cast<char>(
      toupper(static_cast<unsigned char>(messageBuffer[index]))
    );
  }

  Serial.print(F("RX ARINC429:"));
  Serial.println(messageBuffer + 9);
  Serial.print(F("OK ARINC429:"));
  Serial.println(messageBuffer + 9);
}

void setup() {
  Serial.begin(SERIAL_BAUD_RATE);
  messageBuffer[0] = '\0';
}

void loop() {
  while (Serial.available() > 0) {
    const char incoming = static_cast<char>(Serial.read());

    if (incoming == '\n') {
      processMessage();
      messageLength = 0;
      messageTooLong = false;
      messageInvalid = false;
      carriageReturnSeen = false;
      messageBuffer[0] = '\0';
      continue;
    }

    if (incoming == '\r') {
      if (messageLength != 17 || carriageReturnSeen) {
        messageInvalid = true;
      }
      carriageReturnSeen = true;
      continue;
    }

    if (carriageReturnSeen) {
      messageInvalid = true;
    }

    if (messageLength < MESSAGE_BUFFER_SIZE - 1) {
      messageBuffer[messageLength] = incoming;
      messageLength += 1;
    } else {
      messageTooLong = true;
    }
  }
}
