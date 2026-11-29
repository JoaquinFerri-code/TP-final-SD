# Pruebas en PC (sin hardware ni Wokwi). Requiere g++ y git.
#   make           -> compila y corre las verificaciones del collar
#   make test-unit -> verificaciones de la unidad: BLE (vectores del perfil Ovenbird v1),
#                     LoRa (vectores de la trama, dedupe, collar_online, cola de comandos)
#                     y flujo (UnitCore + BleNotifier: del collar a lo que se publica por BLE)
# Se fija TinyGPSPlus v1.0.3: es la version que trae Wokwi (no tiene FixQuality()).
COMMON = ../common
COLLAR = ../collar
UNIT   = ../unit
TGP    = .deps/TinyGPSPlus/src

all: test test-unit

$(TGP)/TinyGPS++.cpp:
	git clone https://github.com/mikalhart/TinyGPSPlus.git .deps/TinyGPSPlus
	cd .deps/TinyGPSPlus && git checkout v1.0.3

test: test_pc.cpp $(TGP)/TinyGPS++.cpp
	g++ -std=c++11 -DARDUINO=100 -Wall -Wextra -Wno-implicit-fallthrough \
	    -Istubs -I$(COMMON) -I$(COLLAR) -I$(TGP) \
	    test_pc.cpp stubs/millis_stub.cpp $(TGP)/TinyGPS++.cpp -o test_pc
	./test_pc

test-unit: test_unit_ble.cpp test_unit_radio.cpp test_unit_flow.cpp $(UNIT)/*.h $(COMMON)/Protocol.h
	g++ -std=c++11 -Wall -Wextra -I$(UNIT) -I$(COMMON) test_unit_ble.cpp -o test_unit_ble
	./test_unit_ble
	g++ -std=c++11 -Wall -Wextra -I$(UNIT) -I$(COMMON) test_unit_radio.cpp -o test_unit_radio
	./test_unit_radio
	g++ -std=c++11 -Wall -Wextra -I$(UNIT) -I$(COMMON) test_unit_flow.cpp -o test_unit_flow
	./test_unit_flow

clean:
	rm -rf test_pc test_unit_ble test_unit_radio test_unit_flow .deps
