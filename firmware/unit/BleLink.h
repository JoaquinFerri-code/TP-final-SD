#pragma once
// =====================================================================
// BleLink.h - Lado BLE de la unidad segun el perfil Ovenbird v1.
// Es el UNICO archivo que conoce NimBLE: si se cambia de biblioteca BLE,
// se toca solo esto. Los bytes los arma BleCodec.h (puro, probado en PC).
//
// Roles: la unidad es el periferico (servidor GATT) y la app Ovenbird
// Smart es el central. Un solo celular a la vez.
// Requiere NimBLE-Arduino 2.x y una placa ESP32 real (Wokwi no simula BT).
// =====================================================================
#include <Arduino.h>
#include <NimBLEDevice.h>
#include <esp_mac.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include "Config.h"
#include "BleCodec.h"

// UUIDs del perfil v1 (mismos 16 bytes que ble_profile.h, en forma de texto).
// Se usan como texto a proposito: las bibliotecas guardan los UUID de 128 bits
// con los bytes al reves y pasarles el arreglo directo es un error tipico.
#define OB_SVC_UUID      "6f76656e-6269-7264-0001-000000000000"
#define OB_PRODUCT_UUID  "6f76656e-6269-7264-0002-000000000000"
#define OB_UID_UUID      "6f76656e-6269-7264-0003-000000000000"
#define OB_PROTO_UUID    "6f76656e-6269-7264-0004-000000000000"
#define OB_FW_UUID       "6f76656e-6269-7264-0005-000000000000"
#define OB_LOCATION_UUID "6f76656e-6269-7264-0010-000000000000"
#define OB_STATUS_UUID   "6f76656e-6269-7264-0011-000000000000"
#define OB_COMMAND_UUID  "6f76656e-6269-7264-0020-000000000000"
#define OB_ACK_UUID      "6f76656e-6269-7264-0021-000000000000"

class BleLink : public NimBLEServerCallbacks, public NimBLECharacteristicCallbacks {
public:
  bool begin(const char* fwVersion) {
    cmdQueue_ = xQueueCreate(CMD_QUEUE_LEN, sizeof(ObBle::Command));
    if (cmdQueue_ == nullptr) return false;

    // UID = MAC Bluetooth, en orden de impresion. Se lee de la placa: nada escrito en el codigo.
    esp_read_mac(uid_, ESP_MAC_BT);
    ObBle::deviceName(uid_, name_);

    if (!NimBLEDevice::init(name_)) return false;
    // Sin bonding ni passkey: el perfil no pide seguridad BLE (la vinculacion es en la nube).

    NimBLEServer* server = NimBLEDevice::createServer();
    server->setCallbacks(this, false);
    server->advertiseOnDisconnect(true);   // al desconectarse el celular, vuelve a anunciarse solo

    NimBLEService* svc = server->createService(OB_SVC_UUID);

    // Fijas (solo lectura). PRODUCT_ID y PROTO_VERSION vienen de ble_profile.h.
    svc->createCharacteristic(OB_PRODUCT_UUID, NIMBLE_PROPERTY::READ)->setValue("ob.lora.unit");
    svc->createCharacteristic(OB_UID_UUID, NIMBLE_PROPERTY::READ)->setValue(uid_, ObBle::UID_LEN);
    const uint8_t proto = 1;
    svc->createCharacteristic(OB_PROTO_UUID, NIMBLE_PROPERTY::READ)->setValue(&proto, 1);
    // FW_VERSION: arranca con el default y la actualiza setFwVersion() cuando llega el TLV 0x01 del collar.
    fw_ = svc->createCharacteristic(OB_FW_UUID, NIMBLE_PROPERTY::READ);
    fw_->setValue(fwVersion);

    // Datos: lectura + notificacion. NimBLE agrega solo el descriptor 0x2902 (CCCD).
    location_ = svc->createCharacteristic(OB_LOCATION_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
    status_   = svc->createCharacteristic(OB_STATUS_UUID,   NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
    location_->setCallbacks(this);
    status_->setCallbacks(this);

    // Comandos: la app escribe (con o sin respuesta, se aceptan las dos) y la unidad confirma.
    command_ = svc->createCharacteristic(OB_COMMAND_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
    command_->setCallbacks(this);
    ack_ = svc->createCharacteristic(OB_ACK_UUID, NIMBLE_PROPERTY::NOTIFY);

    svc->start();

    // Advertising: flags + UUID del service + nombre (3 + 18 + 9 = 30 bytes, entra en 31).
    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    NimBLEAdvertisementData data;
    data.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
    data.setCompleteServices(NimBLEUUID(OB_SVC_UUID));
    data.setName(name_);
    adv->setAdvertisementData(data);
    adv->setMinInterval(msToAdvUnits(BLE_ADV_MIN_MS));   // unidades de 0,625 ms
    adv->setMaxInterval(msToAdvUnits(BLE_ADV_MAX_MS));
    started_ = adv->start();
    return started_;
  }

  // Ultimo valor conocido: siempre se guarda (para las lecturas) y queda pendiente de notificar.
  void setLocation(const uint8_t bytes[ObBle::LOCATION_LEN]) {
    if (!location_) return;
    location_->setValue(bytes, ObBle::LOCATION_LEN);
    locationPending_ = true;
  }
  void setStatus(const uint8_t bytes[ObBle::STATUS_LEN]) {
    if (!status_) return;
    status_->setValue(bytes, ObBle::STATUS_LEN);
    statusPending_ = true;
  }

  // Cambia el valor guardado de FW_VERSION. En el perfil v1 es solo lectura (sin
  // notify): la app ve el valor nuevo la proxima vez que lo lee.
  void setFwVersion(const char* text) {
    if (fw_) fw_->setValue(text);
  }

  // true una sola vez por cada conexion nueva de la app (para pedir REQUEST_TELEMETRY
  // desde loop(): el callback del stack no ejecuta nada).
  bool takeConnectEvent() {
    if (!connectEvent_) return false;
    connectEvent_ = false;
    return true;
  }

  // Llamar en cada loop(). Respeta el limite de Ovenbird: como mucho un reporte
  // por segundo para todo el dispositivo. Si llega un valor nuevo antes, se
  // manda solo el ultimo (no se acumula nada).
  void tick(uint32_t now) {
    if (!connected_) return;
    if (lastReportMs_ != 0 && now - lastReportMs_ < OB_MIN_REPORT_MS) return;
    if (locationPending_) {
      locationPending_ = false;
      location_->notify();
      lastReportMs_ = now ? now : 1;
    } else if (statusPending_) {
      statusPending_ = false;
      status_->notify();
      lastReportMs_ = now ? now : 1;
    }
  }

  // Saca un comando de la cola (lo llena el callback de escritura).
  bool pollCommand(ObBle::Command& c) {
    return cmdQueue_ != nullptr && xQueueReceive(cmdQueue_, &c, 0) == pdTRUE;
  }

  // Los ACK no esperan al limite de 1/s: son la respuesta a algo que pidio la app.
  void sendAck(uint16_t cmdId, uint8_t result) {
    if (!ack_) return;
    uint8_t b[ObBle::ACK_LEN];
    ObBle::buildAck(cmdId, result, b);
    ack_->setValue(b, ObBle::ACK_LEN);
    if (connected_) ack_->notify();
  }

  bool isConnected() const { return connected_; }
  bool isStarted() const { return started_; }
  const char* name() const { return name_; }

  // ---------- Callbacks de NimBLE (corren en la tarea del stack BLE) ----------
  void onConnect(NimBLEServer*, NimBLEConnInfo&) override {
    connected_ = true;
    connectEvent_ = true;
  }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo&, int) override {
    connected_ = false;   // advertiseOnDisconnect(true) vuelve a anunciar
  }

  // Al suscribirse la app, se le manda enseguida el ultimo valor conocido.
  void onSubscribe(NimBLECharacteristic* ch, NimBLEConnInfo&, uint16_t subValue) override {
    if (subValue == 0) return;
    if (ch == location_) locationPending_ = true;
    if (ch == status_)   statusPending_ = true;
  }

  // Lo que escribe la app es entrada NO confiable. Aca solo se valida el largo y
  // se encola: nunca se ejecuta nada dentro del callback del stack.
  void onWrite(NimBLECharacteristic* ch, NimBLEConnInfo&) override {
    if (ch != command_) return;
    NimBLEAttValue v = ch->getValue();
    ObBle::Command c;
    if (!ObBle::parseCommand(v.data(), v.length(), c)) return;   // largo distinto de 5: se ignora
    if (xQueueSend(cmdQueue_, &c, 0) != pdTRUE) {
      sendAck(c.cmdId, ObBle::RES_BUSY);                          // cola llena: "ocupado"
    }
  }

private:
  static uint16_t msToAdvUnits(uint16_t ms) { return (uint16_t)((uint32_t)ms * 8 / 5); }

  uint8_t uid_[ObBle::UID_LEN] = {0};
  char    name_[8] = "OB-0000";
  NimBLECharacteristic* fw_       = nullptr;
  NimBLECharacteristic* location_ = nullptr;
  NimBLECharacteristic* status_   = nullptr;
  NimBLECharacteristic* command_  = nullptr;
  NimBLECharacteristic* ack_      = nullptr;
  QueueHandle_t cmdQueue_ = nullptr;
  volatile bool connected_ = false;
  volatile bool connectEvent_ = false;
  volatile bool locationPending_ = false;
  volatile bool statusPending_ = false;
  bool     started_ = false;
  uint32_t lastReportMs_ = 0;
};
