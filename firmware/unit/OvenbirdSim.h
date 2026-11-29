#pragma once

// Subida de telemetria a Ovenbird solo para la simulacion Wokwi.
// La tarea de red esta separada del loop de radio para no bloquear UART/collar.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include <sys/time.h>
#include <math.h>
#include "OvenbirdSim.local.h"
#include "ble_profile.h"

class OvenbirdSim {
public:
  enum State : uint8_t { SIM_DISABLED, WIFI_CONNECTING, WIFI_ERROR, TIME_SYNC, TIME_READY, READY, SENDING, HTTP_ERROR };

  struct Report {
    double lat;
    double lon;
    float hdop;
    uint8_t fix;       // 0=none, 2=2d, 3=3d
    uint8_t battery;
    int8_t rssi;
    int8_t snr;
    bool collarOnline;
    uint16_t fixAgeS;
    uint32_t queuedAtMs;
    char fw[16];
  };

  bool begin() {
    if (strlen(OB_SIM_BRIDGE_TOKEN) == 0 ||
        strcmp(OB_SIM_BRIDGE_TOKEN, "PEGAR_BRIDGE_TOKEN_AQUI") == 0) {
      state_ = SIM_DISABLED;
      return false;
    }
    queue_ = xQueueCreate(1, sizeof(Report));
    if (!queue_) { state_ = SIM_DISABLED; return false; }
    state_ = WIFI_CONNECTING;
    if (xTaskCreatePinnedToCore(taskEntry, "ovenbird", 8192, this, 1, nullptr, 0) != pdPASS) {
      state_ = SIM_DISABLED;
      return false;
    }
    return true;
  }

  void enqueue(const Report& report) {
    if (queue_) xQueueOverwrite(queue_, &report); // si la red se atrasa, conservar el dato mas nuevo
  }

  State state() const { return state_; }
  int httpStatus() const { return httpStatus_; }

private:
  static void taskEntry(void* arg) { static_cast<OvenbirdSim*>(arg)->run(); }

  void run() {
    WiFi.mode(WIFI_STA);
    WiFi.begin(OB_SIM_WIFI_SSID, OB_SIM_WIFI_PASS, OB_SIM_WIFI_CHANNEL);
    for (;;) {
      if (WiFi.status() != WL_CONNECTED) {
        state_ = WIFI_CONNECTING;
        uint32_t start = millis();
        while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) vTaskDelay(pdMS_TO_TICKS(250));
        if (WiFi.status() != WL_CONNECTED) {
          state_ = WIFI_ERROR;
          vTaskDelay(pdMS_TO_TICKS(5000));
          WiFi.reconnect();
          continue;
        }
        syncClock();
      }

      Report r;
      if (xQueueReceive(queue_, &r, pdMS_TO_TICKS(1000)) != pdTRUE) continue;
      if (time(nullptr) < 1700000000) {
        state_ = TIME_SYNC;
        xQueueOverwrite(queue_, &r);
        if ((uint32_t)(millis() - lastHttpDateAttemptMs_) >= 15000UL) {
          lastHttpDateAttemptMs_ = millis();
          if (syncTimeFromHttpDate()) state_ = TIME_READY;
        }
        vTaskDelay(pdMS_TO_TICKS(1000));
        continue;
      }
      sendReport(r);
    }
  }

  void syncClock() {
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
    state_ = TIME_SYNC;
    for (uint8_t i = 0; i < 30 && time(nullptr) < 1700000000; ++i) vTaskDelay(pdMS_TO_TICKS(500));
    if (time(nullptr) >= 1700000000 || syncTimeFromHttpDate()) {
      state_ = TIME_READY;
    }
    lastHttpDateAttemptMs_ = millis();
  }

  bool syncTimeFromHttpDate() {
    WiFiClientSecure client;
    client.setInsecure(); // prototipo Wokwi; validar el certificado fuera de esta simulacion
    HTTPClient http;
    const String url = String(OB_SIM_BASE_URL) + "/";
    if (!http.begin(client, url)) return false;
    const char* headers[] = { "Date" };
    http.collectHeaders(headers, 1);
    http.setTimeout(8000);
    const int status = http.sendRequest("HEAD");
    const String dateHeader = http.header("Date");
    http.end();
    if (status <= 0 || dateHeader.length() < 20) return false;

    char weekday[4] = {}, monthName[4] = {};
    int day = 0, year = 0, hour = 0, minute = 0, second = 0;
    if (sscanf(dateHeader.c_str(), "%3s, %d %3s %d %d:%d:%d",
               weekday, &day, monthName, &year, &hour, &minute, &second) != 7) return false;

    static const char months[] = "JanFebMarAprMayJunJulAugSepOctNovDec";
    const char* monthPos = strstr(months, monthName);
    if (!monthPos || year < 2024 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return false;
    const int month = (int)((monthPos - months) / 3) + 1;
    const int64_t epoch = (int64_t)daysFromCivil(year, (unsigned)month, (unsigned)day) * 86400
                        + hour * 3600 + minute * 60 + second;
    if (epoch < 1700000000LL) return false;

    struct timeval tv = {};
    tv.tv_sec = (time_t)epoch;
    tv.tv_usec = 0;
    return settimeofday(&tv, nullptr) == 0;
  }

  static int64_t daysFromCivil(int year, unsigned month, unsigned day) {
    year -= month <= 2;
    const int era = (year >= 0 ? year : year - 399) / 400;
    const unsigned yearOfEra = (unsigned)(year - era * 400);
    const unsigned monthPrime = month > 2 ? month - 3 : month + 9;
    const unsigned dayOfYear = (153 * monthPrime + 2) / 5 + day - 1;
    const unsigned dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear;
    return (int64_t)era * 146097 + dayOfEra - 719468;
  }

  void sendReport(const Report& r) {
    state_ = SENDING;
    const time_t now = time(nullptr);
    time_t reportTs = now;
    if (r.fix != 0 && r.fixAgeS != 0xFFFF) {
      uint32_t ageS = r.fixAgeS + (uint32_t)(millis() - r.queuedAtMs) / 1000UL;
      if ((time_t)ageS < reportTs) reportTs -= ageS;
    }
    // Ovenbird toma el timestamp del reporte para la DP location. La DP tiene
    // catalogo cerrado: lat/lon/fix/hdop; no agregarle campos propios.
    char body[480];
    const char* fixName = r.fix == 3 ? "3d" : (r.fix == 2 ? "2d" : "none");
    const bool haveCoords = r.fix != 0 && isfinite(r.lat) && isfinite(r.lon) && fabs(r.lat) <= 90 && fabs(r.lon) <= 180;
    char location[160] = "";
    char battery[32] = "";
    if (r.battery <= 100) snprintf(battery, sizeof(battery), "\"battery_pct\":%u,", (unsigned)r.battery);
    if (haveCoords) {
      if (isfinite(r.hdop) && r.hdop >= 0)
        snprintf(location, sizeof(location), "\"location\":{\"lat\":%.6f,\"lon\":%.6f,\"fix\":\"%s\",\"hdop\":%.2f},",
                 r.lat, r.lon, fixName, r.hdop);
      else
        snprintf(location, sizeof(location), "\"location\":{\"lat\":%.6f,\"lon\":%.6f,\"fix\":\"%s\"},",
                 r.lat, r.lon, fixName);
    }
    snprintf(body, sizeof(body),
      "{\"reports\":[{\"seq\":%lu,\"ts\":%lu,\"dps\":{%s%s\"link_rssi_dbm\":%d,\"link_snr_db\":%d,\"collar_online\":%s,\"fw_version\":\"%s\"}}]}",
      (unsigned long)nextCloudSeq(), (unsigned long)reportTs, location, battery,
      (int)r.rssi, (int)r.snr,
      r.collarOnline ? "true" : "false", r.fw[0] ? r.fw : "1.0.0");

    WiFiClientSecure client;
    client.setInsecure(); // prototipo Wokwi: instalar CA antes de cualquier uso real
    HTTPClient http;
    String url = String(OB_SIM_BASE_URL) + "/v1/ingest";
    if (!http.begin(client, url)) { httpStatus_ = -100; state_ = HTTP_ERROR; return; }
    http.setTimeout(8000);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("Authorization", String("Bearer ") + OB_SIM_BRIDGE_TOKEN);
    int status = http.POST((uint8_t*)body, strlen(body));
    http.end();
    httpStatus_ = status;
    state_ = (status >= 200 && status < 300) ? READY : HTTP_ERROR;
  }

  uint32_t nextCloudSeq() {
    if (cloudSeq_ == 0) cloudSeq_ = (uint32_t)(time(nullptr) - 1700000000L);
    return ++cloudSeq_;
  }

  QueueHandle_t queue_ = nullptr;
  volatile State state_ = SIM_DISABLED;
  volatile int httpStatus_ = 0;
  uint32_t cloudSeq_ = 0;
  uint32_t lastHttpDateAttemptMs_ = 0;
};

