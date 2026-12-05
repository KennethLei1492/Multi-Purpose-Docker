// ESP32 sensor node: emits one JSON reading per second over serial.
// Replace readSensor() with your sensor (soil moisture, air quality, heart rate...).
#include <Arduino.h>

static float readSensor() {
  return analogRead(34) * (3.3f / 4095.0f);  // volts on GPIO34
}

void setup() {
  Serial.begin(115200);
}

void loop() {
  Serial.printf("{\"ts\":%lu,\"volts\":%.3f}\n", millis(), readSensor());
  delay(1000);
}
