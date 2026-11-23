# Pruebas en PC (sin hardware ni Wokwi). Requiere g++ y git.
#   make        -> compila y corre las verificaciones
# Se fija TinyGPSPlus v1.0.3: es la version que trae Wokwi (no tiene FixQuality()).
COMMON = ../common
COLLAR = ../collar
TGP    = .deps/TinyGPSPlus/src

all: test

$(TGP)/TinyGPS++.cpp:
	git clone https://github.com/mikalhart/TinyGPSPlus.git .deps/TinyGPSPlus
	cd .deps/TinyGPSPlus && git checkout v1.0.3

test: test_pc.cpp $(TGP)/TinyGPS++.cpp
	g++ -std=c++11 -DARDUINO=100 -Wall -Wextra -Wno-implicit-fallthrough \
	    -Istubs -I$(COMMON) -I$(COLLAR) -I$(TGP) \
	    test_pc.cpp stubs/millis_stub.cpp $(TGP)/TinyGPS++.cpp -o test_pc
	./test_pc

clean:
	rm -rf test_pc .deps
