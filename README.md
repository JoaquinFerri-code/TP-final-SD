# TP final IoT · Grupo 2 · Calidad de GPS

Sistema de seguimiento de mascotas: un collar con GPS, una unidad que lo escucha por LoRa, la nube Ovenbird y nuestra app web **PATROCLO ¿Dónde está?** (backend NestJS + frontend Next.js).

## Descripción de la variante

**Qué pide la consigna.** La variante Calidad de GPS pide que la posición que ve el usuario sea confiable: reconocer las lecturas imprecisas o incoherentes (sin fix, con mala geometría de satélites, saltos imposibles), evitar que distorsionen el recorrido e indicar qué tan exacta es la ubicación que se muestra.

**Cómo lo resuelve el sistema.** En dos capas:

1. **Filtro principal, en la unidad.** El collar manda en cada telemetría la calidad del GPS en el TLV común `0x20` (satélites y HDOP), junto con el fix y la edad del fix. La unidad es la única que ve todos esos datos, así que ahí se decide: sin fix, con menos de 4 satélites, con HDOP mayor que 5, con una posición vieja o con un salto imposible, la unidad la publica sin fix, así no mueve el punto del mapa en vivo ni cuenta como una posición válida. Las aceptadas llegan a Ovenbird como el punto de datos `location` (`lat`, `lon`, `hdop`, `fix`). Un collar que no manda el TLV `0x20` no se filtra por satélites ni HDOP (su calidad es "desconocida"), pero sí por fix, posición vieja y saltos.
2. **Segunda capa, en el backend.** Las lecturas que llegan a Ovenbird pueden venir de un collar de otro grupo que no filtra, o tener un HDOP alto que la unidad dejó pasar con otro umbral. El backend clasifica cada lectura con un clasificador propio (`backend/src/gps-quality/classifier.ts`), en este orden: `NO_FIX` (sin fix o posición fuera de rango), `LOW_QUALITY` (HDOP mayor que el umbral) y `JUMP` (velocidad imposible respecto del último punto válido). También estima la precisión en metros (`hdop × 2,5`) y un nivel (`HIGH`, `MEDIUM`, `LOW`, `UNKNOWN`, `NONE`).

La variante agrega tres rutas al backend, marcadas en Swagger con `x-variant: gps-quality`:

| Ruta | Para qué |
|---|---|
| `GET /pets/{petId}/gps-quality` | Precisión de la última lectura, hace cuánto llegó y cuántas lecturas se descartaron en el día. |
| `GET /pets/{petId}/gps-track?from&to&includeFiltered` | Recorrido de un rango (hasta 7 días) con cada punto clasificado y un resumen por motivo. |
| `GET/PUT /pets/{petId}/gps-settings` | Umbrales de la mascota (HDOP máximo y velocidad máxima). |

Y en el frontend: el **indicador de precisión** debajo del mapa en vivo (verde, amarillo, rojo o gris, con "±X m · hace N min"), un **círculo** de radio igual a la precisión sobre el punto de la mascota, la pantalla **Recorrido** con la línea de los puntos válidos y el interruptor "Mostrar descartados" (en gris, con su motivo), y el formulario de **umbrales**.

**Convivencia con otros grupos.** El backend anuncia la variante en `GET /api/v1/capabilities` (`"variants": ["gps-quality"]`). El frontend muestra las pantallas de la variante solo si el backend la anuncia: con el backend de otro grupo funciona en modo base y no llama a ninguna ruta `/gps-*`. Del lado del collar, uno de otro grupo que no mande el TLV `0x20` aparece con precisión "desconocida", sin que se descarten sus lecturas.

El detalle de las rutas está en [`docs/API_Calidad_GPS.md`](docs/API_Calidad_GPS.md) y las decisiones, en [Decisiones de diseño](#decisiones-de-diseño). El acuerdo común entre los 8 grupos (trama collar ↔ unidad y API backend ↔ frontend) está en [`docs/ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`](docs/ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md).

## Arquitectura

```mermaid
flowchart LR
  subgraph campo["Producto (placa real)"]
    collar["Collar<br/>Arduino Nano + GPS"]
    unidad["Unidad<br/>ESP32"]
    app["App Ovenbird Smart<br/>(celular)"]
  end

  subgraph sim["Simulación en Wokwi"]
    collarSim["Collar simulado"]
    unidadSim["Unidad simulada<br/>UNIT_TARGET=wokwi-ovenbird"]
  end

  cloud["Ovenbird Cloud"]
  backend["Backend<br/>NestJS · puerto 3001"]
  db[("PostgreSQL 16")]
  front["Frontend<br/>Next.js · puerto 3000<br/>PATROCLO ¿Dónde está?"]

  collar -->|"LoRa (trama binaria + TLV 0x20)"| unidad
  unidad -->|"BLE (perfil v1)"| app
  app -->|"HTTPS"| cloud

  collarSim -->|"UART por puente RFC2217<br/>(serial_bridge.py)"| unidadSim
  unidadSim -.->|"Wi-Fi + HTTPS<br/>POST /v1/ingest"| cloud

  backend -->|"SDK @ovenbird/node"| cloud
  backend -->|"Prisma"| db
  front -->|"REST /api/v1 (JWT)"| backend
  front -->|"SDK @ovenbird/react<br/>(token del mapa)"| cloud
```

| Componente | Quién lo hace | Responsabilidad |
|---|---|---|
| Collar (Arduino Nano + GPS + LoRa) | Grupo 2 | Lee el GPS, filtra en origen, manda telemetría por LoRa con la calidad (TLV `0x20`) y atiende comandos (hacer sonar, cambiar el intervalo). |
| Unidad (ESP32 + LoRa + BLE) | Grupo 2 | Valida las tramas del collar, aplica el filtro principal de la variante, sabe si el collar está en línea y expone el perfil BLE común para la app. |
| App Ovenbird Smart | Cátedra (Ovenbird) | Empareja la unidad con un código y lleva sus datos a la nube por HTTPS. |
| Ovenbird Cloud | Cátedra (Ovenbird) | Guarda dispositivos, estado e historial de cada punto de datos; emite códigos de emparejamiento y tokens del mapa. |
| Backend (NestJS) | Grupo 2 | API REST del contrato común: usuarios, mascotas, vínculo con el collar, token del mapa y las rutas de calidad de GPS. Es el único que conoce el `clientSecret` de Ovenbird. |
| Base de datos (PostgreSQL) | Grupo 2 | Usuarios, mascotas, vínculo mascota ↔ collar, códigos de emparejamiento y umbrales por mascota. Las lecturas del GPS no se guardan: se leen del historial de Ovenbird. |
| Frontend (Next.js) | Grupo 2 | Pantallas de la app: sesión, mascotas, emparejar y vincular el collar, mapa en vivo, indicador de precisión, recorrido y umbrales. |

**Flujo principal.** El collar manda su posición por LoRa a la unidad; la unidad la filtra y la pasa por BLE a la app, que la sube a Ovenbird. El backend nunca recibe tramas: cuando el frontend pide la calidad o el recorrido de una mascota, el backend busca el collar vinculado en su base, le pide a Ovenbird el estado o el historial con `@ovenbird/node`, clasifica las lecturas y responde por `/api/v1`. En la simulación, la unidad de Wokwi salta la app y sube directo a Ovenbird por Wi-Fi, porque Wokwi no simula Bluetooth; del backend para adelante todo es igual.

**Por qué el mapa en vivo no pasa por el backend.** El mapa y la ficha de estado se actualizan cada pocos segundos. Si pasaran por el backend, cada pantalla abierta sumaría pedidos al servidor y a Ovenbird sin agregar nada. Por eso el frontend le pide al backend solo un **token de corta duración** (`POST /embed-token`, 15 minutos por defecto) que sirve únicamente para los collares del usuario, y con ese token `@ovenbird/react` habla directo con Ovenbird. El `clientSecret` sigue solo en el backend. Lo que sí pasa por el backend es lo que necesita nuestra lógica: la calidad, el recorrido filtrado y los umbrales.

## Cómo ejecutar cada componente

### Requisitos

- **Node.js 20 o superior** (lo exige `@ovenbird/node`; probado con Node 24 y npm 11).
- **Docker** con **Docker Compose** (para PostgreSQL).
- Las credenciales (`clientId` y `clientSecret`) de un proyecto de **Ovenbird Cloud**.

> **Windows/PowerShell:** si `npm` da "la ejecución de scripts está deshabilitada", usar `npm.cmd` en lugar de `npm`, o ejecutar una vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
>
> No trabajar el repositorio dentro de una carpeta sincronizada (Google Drive, OneDrive): `npm install` falla ahí.

### Base de datos

PostgreSQL 16 corre en Docker. El contenedor se llama `tp_mascotas_db`, usa el puerto `5432` y guarda los datos en el volumen `pgdata`.

1. En la raíz del repositorio, copiar `.env.example` a `.env` y completar el usuario y la clave (ver [Variables de entorno](#variables-de-entorno)):
   ```bash
   cp .env.example .env          # PowerShell: Copy-Item .env.example .env
   ```
2. Levantar la base:
   ```bash
   docker compose up -d
   docker compose ps             # tiene que figurar "healthy"
   ```
3. Aplicar las migraciones de Prisma. Se hace desde `backend/`, después de instalar el backend y configurar su `DATABASE_URL` (pasos 1 y 2 de la sección siguiente):
   ```bash
   cd backend
   npm run prisma:deploy         # aplica las migraciones que ya están en prisma/migrations
   ```
   Si se cambia `prisma/schema.prisma`, se crea una migración nueva con `npm run prisma:migrate` (`prisma migrate dev`).

Para apagar la base: `docker compose down` (los datos quedan en el volumen). `docker compose down -v` también **borra los datos**.

**PostgreSQL en la nube (sin Docker).** También se puede usar una base PostgreSQL alojada, por ejemplo en [Neon](https://neon.tech): alcanza con poner su cadena de conexión en `DATABASE_URL` de `backend/.env`, con `?sslmode=require` al final (por ejemplo `postgresql://USUARIO:CLAVE@HOST/tp_mascotas?sslmode=require`), y aplicar las migraciones con `npm run prisma:deploy`. En ese caso no hace falta Docker ni el `.env` de la raíz.

### Backend

API REST en NestJS 10 + TypeScript, puerto `3001`.

1. Instalar las dependencias. `@ovenbird/node` no está en npm: `package.json` ya lo trae desde la URL de descarga de Ovenbird, así que alcanza con:
   ```bash
   cd backend
   npm install                   # también genera el cliente de Prisma (postinstall)
   ```
   Si al arrancar aparece un error del cliente de Prisma, generarlo a mano con `npm run prisma:generate`.
2. Copiar `backend/.env.example` a `backend/.env` y completarlo. `DATABASE_URL` tiene que usar el mismo usuario, clave y base que el `.env` de la raíz.
3. Aplicar las migraciones: `npm run prisma:deploy`. La base tiene que estar levantada.
4. Arrancar:
   ```bash
   npm run start:dev             # desarrollo, se reinicia con cada cambio
   # o bien, para producción:
   npm run build
   npm run start:prod
   ```
   Si falta una variable obligatoria o tiene un valor inválido, el backend **no arranca** y muestra cuál es.

Una vez levantado:

| Qué | Dónde |
|---|---|
| API | `http://localhost:3001/api/v1` |
| Swagger (documentación interactiva) | `http://localhost:3001/api/docs` |
| OpenAPI en JSON | `http://localhost:3001/api/docs-json` |
| Prueba rápida | `GET http://localhost:3001/api/v1/capabilities` → `{ "apiVersion": "1", "variants": ["gps-quality"] }` |

En Swagger, el botón **Authorize** recibe el `accessToken` de `POST /auth/login` para probar las rutas protegidas.

Rutas implementadas:

| Módulo | Rutas |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Mascotas | `GET/POST /pets`, `GET/PATCH/DELETE /pets/{petId}` |
| Dispositivos | `POST /pairing-codes`, `GET /devices`, `PUT/DELETE /pets/{petId}/device` |
| Mapa | `POST /embed-token` |
| Variantes | `GET /capabilities` |
| Calidad de GPS (variante `gps-quality`) | `GET /pets/{petId}/gps-quality`, `GET /pets/{petId}/gps-track?from&to&includeFiltered`, `GET/PUT /pets/{petId}/gps-settings` |

**Pruebas:**

```bash
npm test                        # todas las pruebas (Jest)
npm run test:cov                # con cobertura (queda en backend/coverage/)
npm run lint                    # ESLint (corrige lo que puede)
```

Las pruebas no necesitan la base de datos ni Ovenbird: usan tablas en memoria (`test/fakes/`) y el adaptador de Ovenbird simulado (`test/ovenbird.mock.ts`). Están en `src/**/*.spec.ts` (servicios) y `test/*.spec.ts` (HTTP).

### Frontend

Next.js 14 (App Router) + TypeScript, puerto `3000`. La app se llama **PATROCLO ¿Dónde está?**.

1. Instalar las dependencias. `@ovenbird/react` tampoco está en npm: `package.json` lo trae desde la URL de descarga de Ovenbird.
   ```bash
   cd frontend
   npm install
   ```
2. Copiar `frontend/.env.example` a `frontend/.env.local` y ajustarlo (ver [Variables de entorno](#variables-de-entorno)). Para trabajar **sin backend**, poner `NEXT_PUBLIC_USE_MOCKS=true`: las llamadas las responden datos de prueba en el navegador.
3. Arrancar:
   ```bash
   npm run dev                   # desarrollo, http://localhost:3000
   # o bien, para producción:
   npm run build                 # compila la app optimizada en .next/
   npm run start                 # la sirve en http://localhost:3000
   ```
   En modo producción, las variables `NEXT_PUBLIC_*` quedan fijas al compilar: si se cambian (por ejemplo, para apuntar al backend de otro grupo), hay que volver a correr `npm run build`. El build descarga las tipografías de Google Fonts, así que necesita conexión a Internet.

Pantallas: `/login` (ingresar), `/registro` (crear cuenta), `/mascotas` ("Mis mascotas": listado de a 20 con páginas, botones para el collar, editar y borrar; `/` lleva ahí), `/mascotas/nueva` (alta), `/mascotas/{id}/editar` (edición), `/mascotas/{id}/collar` (emparejar, vincular y desvincular el collar), `/mascotas/{id}/recorrido` (recorrido filtrado, solo con la variante de calidad de GPS) y `/mapa` (mapa en vivo y estado de cada collar). Las de mascotas y el mapa piden sesión: sin sesión llevan al login y, después de entrar, vuelven a la pantalla pedida. Borrar una mascota o desvincular un collar pide confirmación en un diálogo propio. Con datos de prueba existe siempre el usuario `demo@example.com` / `demo1234`, que arranca con dos mascotas (Firulais y Michi). Los usuarios que se registran, las mascotas que se cargan y los collares duran hasta recargar la página.

**Emparejar un collar:** en `/mascotas/{id}/collar`, "Emparejar collar" pide un código (`POST /pairing-codes`) y lo muestra con la cuenta regresiva de sus 10 minutos. Ese código se ingresa en la app Ovenbird Smart del celular, con la unidad del collar cerca. Cuando termina el emparejamiento, el collar aparece en "Collares disponibles" (mientras el código está vigente, la lista se actualiza sola cada 10 segundos) y se vincula con "Vincular a <mascota>". Con datos de prueba, generar un código hace aparecer un "collar nuevo" a los 3 segundos, como si se hubiera usado la app.

**Mapa en vivo:** `/mapa` ("Mapa" en la barra lateral) muestra en un mapa de Ovenbird todas las mascotas con collar. Al elegir una, en la lista o tocando su punto, el mapa la centra y aparece su ficha de estado: conexión de la unidad, conexión del collar, batería, última vez visto y hace cuánto llegó la última posición. El mapa y la ficha hablan directo con Ovenbird mediante `@ovenbird/react`, con un token de corta duración que da el backend (`POST /embed-token`). Para que funcione:
- El origen del frontend (por ejemplo `http://localhost:3000`) tiene que estar cargado como origen autorizado en el proyecto de Ovenbird. Si no, el navegador bloquea los pedidos y el mapa no carga.
- Con `NEXT_PUBLIC_USE_MOCKS=true` no hay token real, así que en lugar del mapa se ve un aviso. La lista de mascotas con collar sí funciona.
- Si el usuario no tiene ningún collar vinculado, no se muestra el mapa: aparece un mensaje con un botón para ir a vincular uno.

**Calidad de GPS (variante del grupo):** solo aparece si el backend anuncia `gps-quality` en `GET /capabilities`. Con el backend de otro grupo, estas pantallas y enlaces no se muestran y no se llama a ninguna de sus rutas.
- En `/mapa`, debajo del mapa: indicador de precisión de la mascota elegida (verde, amarillo, rojo o gris según `accuracy`), con "±X m · hace N min", un aviso si la posición es vieja y las lecturas descartadas en el día. Se actualiza cada 30 s (`GET /pets/{id}/gps-quality`). Sobre el punto se dibuja un círculo de radio `accuracyM`.
- En `/mascotas/{id}/recorrido` (botón "Recorrido" en "Mis mascotas", o "Ver el recorrido" en el mapa): el recorrido de un rango, con la línea de los puntos válidos y el interruptor "Mostrar descartados" (en gris, con el motivo). Abre con la última hora. Se puede elegir hasta 7 días, pero un rango largo tarda: 24 h, unos 9 s; 7 días, alrededor de un minuto. La pantalla lo avisa, muestra cuánto lleva esperando y deja cancelar.
- En la misma pantalla, "Umbrales del filtro" muestra el HDOP máximo y la velocidad máxima de la mascota, y "Cambiar umbrales" abre un formulario (HDOP 1 a 20, velocidad 5 a 150 km/h, con coma o punto decimal) que valida en el navegador y muestra debajo de cada campo los errores del backend. Al guardar, se vuelve a pedir el mismo rango y el recorrido aparece clasificado con los umbrales nuevos: **se aplican a todo el recorrido, también al ya pasado** (el formulario lo avisa). Si el backend tiene la variante pero no estas rutas (son opcionales), la sección lo dice y el recorrido funciona igual.
- Con datos de prueba, el indicador y el recorrido funcionan con puntos generados (uno por minuto, con algunos saltos, lecturas de HDOP alto y lecturas sin fix). Los umbrales también: bajar el HDOP máximo a 2 descarta más lecturas, y subirlo a 10 deja pasar las de HDOP alto.

La página `http://localhost:3000/diagnostico` muestra contra qué backend trabaja el frontend y si usa datos de prueba. Tiene dos botones: "Consultar capacidades" llama a `GET /capabilities` y "Probar un error" llama a una ruta que no existe, para ver cómo se muestra un error RFC 9457 (`title` y `detail`). Sirve también en las pruebas cruzadas: para usar el backend de otro grupo alcanza con cambiar `NEXT_PUBLIC_API_URL`.

**Pruebas:**

```bash
npm test                        # Jest: cliente de la API, sesión, formularios y pantallas
npm run typecheck               # TypeScript sin compilar
npm run lint                    # ESLint
```

**Formato:** el frontend usa la misma configuración de Prettier que el backend (`frontend/.prettierrc`: comillas simples, coma final y fin de línea LF). Prettier no está entre las dependencias del frontend; se usa el del backend (hace falta `npm install` en `backend/`). Formatear solo los archivos que se tocan:

```bash
../backend/node_modules/.bin/prettier --write src/app/globals.css src/components/AppSidebar.tsx
```

Las pruebas no necesitan el backend ni Ovenbird: reemplazan `fetch` o usan los datos de prueba, y `@ovenbird/react` se simula. Las de lógica (`*.test.ts`) corren en Node; las de pantallas (`*.test.tsx`) en jsdom con Testing Library, y recorren registrarse, salir y volver a entrar, el alta, la edición, la baja y las páginas de "Mis mascotas", el emparejamiento, el vínculo y la desvinculación del collar, el mapa (sin collares, datos de prueba, elegir una mascota, estado del collar y de la unidad, posición vieja) y la calidad de GPS (indicador, círculo, recorrido, rangos largos, cancelar, umbrales con su validación y la nueva clasificación, y un backend sin la variante), incluidos los errores del backend. El mapa del recorrido (Leaflet) también se simula.

### Firmware

El firmware está en [`firmware/`](firmware/): el collar (Arduino Nano) en `collar/`, la unidad (ESP32) en `unit/`, la trama común en `common/Protocol.h`, las pruebas en la PC en `test/` y dos herramientas en `tools/` (`serial_bridge.py`, el puente serie entre simulaciones, y `frames.py`, que decodifica tramas). La configuración de cada placa está en su `Config.h` (pines, `DEV_ID`, umbrales del filtro, tiempos) y las bibliotecas, en su `libraries.txt`.

**Proyectos de Wokwi:** 
   **Collar**: https://wokwi.com/projects/482069640605289473
   **Unidad ESP32**: https://wokwi.com/projects/482070458899405825

**Requisitos (una sola vez).** [`arduino-cli`](https://arduino.github.io/arduino-cli/) en el `PATH`, la extensión **Wokwi for VS Code** (con su licencia gratuita), Git Bash para los `build.sh`, y Python 3 con PySerial para el puente:

```bash
arduino-cli core install arduino:avr            # collar (Nano)
arduino-cli core install esp32:esp32            # unidad (ESP32)
arduino-cli lib install "TinyGPSPlus" "LoRa" "Adafruit SSD1306" "Adafruit GFX Library" "NimBLE-Arduino"
py -m pip install pyserial                      # o: python3 -m pip install pyserial
```

**Destinos de compilación.** Cada `build.sh` copia los fuentes a `build/sketch/` y compila con `arduino-cli`; no hace falta editar `Config.h`. Los `wokwi.toml` ya apuntan a lo que generan.

| Comando (Git Bash) | Qué compila |
|---|---|
| `cd firmware/collar && ./build.sh` | Collar para Wokwi, con el radio simulado por el puerto serie (en texto hexadecimal, para pegar tramas a mano). |
| `cd firmware/collar && COLLAR_RADIOSIM_HEX=0 ./build.sh` | Collar para Wokwi en bytes crudos, para conectarlo con la unidad por el puente. |
| `cd firmware/collar && COLLAR_RADIO=lora ./build.sh` | Collar para la placa, con el módulo LoRa real. |
| `cd firmware/unit && ./build.sh` | Unidad para Wokwi (`UNIT_TARGET=wokwi`, por defecto): radio simulado en hexadecimal y sin BLE. |
| `cd firmware/unit && UNIT_RADIOSIM_HEX=0 ./build.sh` | Lo mismo, en bytes crudos, para el puente con el collar. |
| `cd firmware/unit && UNIT_TARGET=wokwi-ovenbird ./build.sh` | Unidad para Wokwi que además **sube los datos a Ovenbird por Wi-Fi** (bytes crudos, sin BLE). Necesita `OvenbirdSim.local.h` (ver abajo). |
| `cd firmware/unit && UNIT_TARGET=placa ./build.sh` | Unidad para la placa: LoRa real (SX1278) y BLE. |

En PowerShell, la variable se pone antes: `$env:UNIT_TARGET = "wokwi-ovenbird"; bash build.sh`.

**Pruebas en la PC (sin placa ni Wokwi):** necesitan `g++` (y `git` para `make test`, que descarga TinyGPSPlus v1.0.3, la misma versión que trae Wokwi).

```bash
cd firmware/test
make test-unit      # unidad: perfil BLE y trama LoRa
make test           # collar (Protocol.h es común: correrlo también si se toca)
```

Sin `make`, las de la unidad son:

```bash
g++ -std=c++11 -Wall -Wextra -I../unit -I../common test_unit_ble.cpp   -o test_unit_ble   && ./test_unit_ble
g++ -std=c++11 -Wall -Wextra -I../unit -I../common test_unit_radio.cpp -o test_unit_radio && ./test_unit_radio
```

Cubren los vectores oficiales del perfil BLE v1 y de la trama LoRa, la validación de tramas y TLVs, los duplicados, `collar_online`, RSSI y SNR, la cola de comandos, el filtro de saltos y la versión de firmware. Tienen que terminar con `0 fallas`.

#### Unidad sola en Wokwi (tramas a mano)

1. `cd firmware/unit && ./build.sh` y, en VS Code con la carpeta `firmware/unit` abierta, `F1` → **Wokwi: Start Simulator**.
2. Al arrancar suena el bip y el Monitor Serie muestra `# unidad G2 - radio ok`, la trama `AA 55 01 02 0C 02 01 .. 03 00 .. ..` (`REQUEST_TELEMETRY`) cuatro veces y `# cmd N codigo 0x03 sin respuesta del collar`. Las líneas que empiezan con `#` son diagnóstico; las demás, tramas que manda la unidad.
3. Pegar en el Monitor Serie una telemetría de `firmware/test/salida_esperada_collar.txt` (salida real del collar) y apretar Enter → `# telemetria seq X fix publicado Y bat Z` y `# collar online`. `fix publicado` es el fix que la unidad publica después de su filtro (0 = no se publica posición, 2 = 2D, 3 = 3D).
4. **Duplicada:** pegar otra vez la misma línea → `# telemetria duplicada seq X`. Usar una línea a partir de la 8 del archivo: las tres primeras telemetrías traen REINICIO = 1, que según el acuerdo común limpia el historial de `SEQ`, así que esas se aceptan aunque se repitan.
5. **Corrupta:** con un byte cambiado, la trama no aparece: el re-sincronizador del radio simulado descarta en silencio las tramas con CRC, SYNC o largo inválidos. Con otro `DEV_ID` también se descarta en silencio (en clase hay muchos collares en la misma frecuencia). Los demás fallos se informan con `# telemetria descartada (motivo N)`, donde N es el `RxStatus` de `common/Protocol.h`.
6. **Enlace caído:** sin tramas durante 60 s → `# collar offline`.

Los vectores de la especificación común usan `DEV_ID 0x0401`: para probarlos tal cual, cambiar por un rato `LINKED_COLLAR_DEV_ID` en `unit/Config.h`.

#### Collar y unidad en Wokwi

1. Compilar los dos en bytes crudos: el collar con `COLLAR_RADIOSIM_HEX=0 ./build.sh` y la unidad con `UNIT_RADIOSIM_HEX=0 ./build.sh` (o con `UNIT_TARGET=wokwi-ovenbird`, ver más abajo).
2. Abrir `firmware/collar` y `firmware/unit` en **dos ventanas** de VS Code y, en cada una, `F1` → **Wokwi: Start Simulator**. El collar expone el puerto RFC2217 `4000` y la unidad el `4001`.
3. Desde la raíz del repositorio, conectar las dos simulaciones con el puente (en una sola línea):
   ```bash
   py firmware/tools/serial_bridge.py --collar rfc2217://localhost:4000 --unit rfc2217://localhost:4001 --capture trafico.txt
   ```
4. En la terminal del puente aparecen las tramas decodificadas: la unidad pide telemetría, el collar responde con un ACK y después llegan las telemetrías periódicas de la ruta GPS simulada, con lecturas aceptadas y rechazadas. Si solo hay tráfico del collar, reiniciar la simulación de la unidad. Con `--interactive` se le pueden mandar comandos al collar (`find_me 10`, `set_interval 15`).

Los monitores serie de Wokwi muestran caracteres raros en este modo: es normal, porque transportan bytes binarios. No abrir otro cliente serie en esos puertos mientras el puente está conectado.

Con `--capture trafico.txt` el puente guarda las tramas en hexadecimal; `py firmware/tools/frames.py decode trafico.txt` las decodifica y tiene que terminar con `0 invalidas`. Los comandos de `--interactive` se inyectan directo en el collar: prueban su receptor, el buzzer y el LED, el intervalo y el ACK, pero no la cola de comandos de la unidad ni el BLE.

Problemas frecuentes:

| Síntoma | Qué hacer |
|---|---|
| `No se pudo abrir ...:4000` o `:4001` | La simulación de ese lado no está corriendo, su `wokwi.toml` no tiene el puerto, u otra aplicación lo usa. |
| `No module named serial` | `py -m pip install pyserial`. |
| Solo hay tráfico `collar -> unidad` | Reiniciar la simulación de la unidad con el puente activo: pide telemetría al arrancar, y si arrancó antes que el puente ya agotó sus reintentos. |
| `write_timeout is currently not supported` | Usar la versión de `serial_bridge.py` del repositorio. |

#### Unidad de Wokwi conectada a Ovenbird (prueba de punta a punta)

Wokwi no simula Bluetooth, así que la unidad no puede hablar con la app. Con `UNIT_TARGET=wokwi-ovenbird` hace ella misma lo que haría la app: se conecta a la red `Wokwi-GUEST`, sincroniza la hora y manda cada reporte a Ovenbird con `POST /v1/ingest`. Es una ruta de prueba: no reemplaza el camino con BLE de la placa.

1. **Emparejar la unidad simulada.** En el frontend, en la pantalla "Collar" de una mascota, tocar "Emparejar collar" y copiar el código (vale 10 minutos). Canjearlo en Ovenbird con `POST /v1/app/pair` y este cuerpo, usando un `uid` **nuevo** que no se haya usado antes:
   ```json
   { "code": "<código del frontend>", "productId": "ob.lora.unit", "uid": "<uid nuevo>", "name": "Unidad G2 Wokwi" }
   ```
   La respuesta trae el `bridgeToken` del dispositivo. El `uid` tiene que ser nuevo porque un dispositivo que ya existe en Ovenbird conserva su fecha de creación y no aparece como disponible con un código nuevo (ver [Pruebas de punta a punta](#pruebas-de-punta-a-punta-e-interoperabilidad)). El pedido no lleva autenticación: el código es la credencial. Desde PowerShell, sin mostrar el token en pantalla:
   ```powershell
   $code = Read-Host "Codigo de emparejamiento"
   $body = @{ code = $code.Trim(); productId = "ob.lora.unit"; uid = "<uid nuevo>"; name = "Unidad G2 Wokwi" } | ConvertTo-Json
   $r = Invoke-RestMethod -Method Post -Uri "https://iotplatform.ovenbirdconsulting.com.ar/v1/app/pair" -ContentType "application/json" -Body $body
   "deviceId: $($r.deviceId) · apiBaseUrl: $($r.apiBaseUrl)"
   Set-Clipboard $r.bridgeToken      # queda en el portapapeles, listo para el paso 2
   ```
   Ojo: el `bridgeToken` es largo; el código del frontend (`XXX-XXX`) no sirve como token y da `HTTP 401`.
2. **Configurar el token sin subirlo.** Copiar `firmware/unit/OvenbirdSim.local.h.example` a `firmware/unit/OvenbirdSim.local.h` y poner el `bridgeToken` en `OB_SIM_BRIDGE_TOKEN` (el resto ya viene para Wokwi). Git ignora ese archivo: el token no va en ningún archivo versionado, ni en el proyecto público de Wokwi, ni en capturas. Como el gateway público de Wokwi puede ver el tráfico, usar el token de un dispositivo de prueba.
3. **Compilar y correr.** La unidad con `UNIT_TARGET=wokwi-ovenbird ./build.sh` y el collar con `COLLAR_RADIOSIM_HEX=0 ./build.sh`; arrancar las dos simulaciones y el puente como en la sección anterior. El OLED de la unidad muestra el estado en la línea `Cloud:` (`WiFi...`, `hora UTC...`, `subiendo...`) hasta llegar a `Ovenbird OK`. En este modo el puerto serie es el enlace con el collar, así que el diagnóstico está solo en el OLED:

   | `Cloud:` | Qué significa |
   |---|---|
   | `sin token` | `OB_SIM_BRIDGE_TOKEN` está vacío o con el texto de ejemplo: completarlo y recompilar. |
   | `WiFi...` / `WiFi error` | Sin red: revisar el SSID (`Wokwi-GUEST`), la clave vacía y el canal 6. |
   | `hora UTC...` | Esperando la hora por NTP (o del encabezado `Date` de Ovenbird). Sin hora válida no se manda nada. |
   | `hora lista` | Reloj sincronizado; espera la próxima telemetría del collar. |
   | `subiendo...` | Envío HTTPS en curso. |
   | `HTTP <código>` | `401`: el token no es válido (ver el paso 1). Otros `4xx`: URL, permisos o cuerpo. `5xx`: problema de Ovenbird. Negativo: error de conexión (`-100`, no se pudo iniciar HTTPS). |
   | `Ovenbird OK` | El último envío devolvió `2xx`. |
4. **Vincular y mirar.** En la pantalla "Collar", el dispositivo aparece en "Collares disponibles"; se vincula a la mascota y se ven la posición en vivo en el mapa, el indicador de precisión y el recorrido filtrado.

**Qué hace cada parte en este modo.** La unidad manda en cada reporte una secuencia propia, la hora UTC (la del reporte menos `FIX_AGE`) y los puntos de datos `battery_pct`, `link_rssi_dbm`, `link_snr_db`, `collar_online` y `fw_version`, más `location` (`lat`, `lon`, `fix`, `hdop`) solo si aceptó el fix. El backend no cambia: no recibe tramas ni conoce el `bridgeToken`; lee de Ovenbird con `@ovenbird/node`, como con la app. El catálogo de `location` es cerrado, así que los satélites, la altitud y el motivo de rechazo no se suben, y una lectura que la unidad rechaza no llega a Ovenbird: el backend no puede contarla entre sus descartados.

**Limitación.** La conexión HTTPS de este modo no valida el certificado del servidor (`setInsecure`). Es aceptable solo como ayuda de simulación: no es el camino del producto y no hay que copiarlo a la placa.

#### En la placa

La unidad se compila con `UNIT_TARGET=placa` y el collar con `COLLAR_RADIO=lora`, y se cargan con `arduino-cli upload` (el puerto se ve con `arduino-cli board list`):

```bash
cd firmware/unit && UNIT_TARGET=placa ./build.sh
arduino-cli upload  -p COMy --fqbn esp32:esp32:esp32 --input-dir build
arduino-cli monitor -p COMy -c baudrate=115200
```

El collar se carga igual, con `--fqbn arduino:avr:nano` (un Nano clon con bootloader viejo usa `arduino:avr:nano:cpu=atmega328old`). Por el monitor serie de la unidad tiene que salir `# unidad G2 - radio ok` (o `ERROR (se reintenta)` sin módulo LoRa) y `# BLE anunciando`. **Este camino no se probó**: no tuvimos una placa ESP32.

**Con nRF Connect (sin collar).** En el celular se escanea: aparece `OB-XXXX`. En el servicio `6f76656e-6269-7264-0001-000000000000` se leen PRODUCT_ID (`ob.lora.unit`), DEVICE_UID (la MAC, 6 bytes), PROTO_VERSION (`01`) y FW_VERSION (`1.0.0` hasta que el collar mande la suya). STATUS notifica con su `seq` (bytes 4 y 5) creciendo. Para los comandos se activan las notificaciones de COMMAND_ACK (`…-0021-…`) y se escribe en COMMAND (`…-0020-…`): `cmd_id` (2 bytes), `opcode` (1) y `arg` (2), en little-endian.

| Escribir | Qué prueba | ACK esperado |
|---|---|---|
| `07 00 01 0A 00` | FIND_ME 10 s sin collar | A los ~4 s, `07 00 03` (sin respuesta del collar) |
| `07 00 01 0A 00` otra vez | Mismo `cmd_id` | `07 00 03` enseguida, sin volver a mandarlo por LoRa |
| `08 00 09 00 00` | Opcode desconocido | `08 00 02` (no soportado) |
| `09 00 02 02 00` | SET_INTERVAL 2 s (el mínimo es 5) | `09 00 02` |
| `0A 00 01 0A` | Solo 4 bytes | Nada (se ignora) |

Al desconectarse, la unidad vuelve a anunciarse sola.

**Con el collar real por LoRa.** Los dos módulos Ra-01 van a **3,3 V** y con la **antena puesta antes de transmitir**:

| Ra-01 | Unidad (D1 R32, GPIO) | Collar (Nano) |
|---|---|---|
| SCK | 18 | D13 |
| MISO | 19 | D12 |
| MOSI | 23 | D11 |
| NSS | 5 | D10 |
| RST | 14 | D9 |
| DIO0 | 26 | D2 |
| VCC / GND | 3V3 / GND | 3,3 V / GND |

En el Nano las señales son de 5 V: hace falta un adaptador de nivel, y su salida de 3,3 V suele no alcanzar para transmitir (conviene un regulador aparte). En la D1 R32 hay que guiarse por los números de GPIO, no por las etiquetas tipo Uno.

Qué tiene que pasar: al arrancar, `# cmd N codigo 0x03 envio 1/4` y su `# ACK ... resultado 0`; después, una telemetría por intervalo y `# collar online`. Con nRF Connect: `01 00 01 05 00` (FIND_ME 5 s) hace sonar el collar y notifica `01 00 00`; `02 00 02 0F 00` pasa el intervalo a 15 s; con el collar apagado, un comando sale 4 veces, termina en `03` y a los 60 s aparece `# collar offline`. Si no llega ninguna telemetría, revisar el cableado, la antena y que el collar se haya compilado con `COLLAR_RADIO=lora`. Si llega la telemetría pero no los ACK, reenviar el comando: el collar escucha en modo *single* y puede perder alguno.

**Con la app Ovenbird Smart.** El **primer emparejamiento** de la unidad real tiene que hacerse con un código de **nuestro frontend**, dentro de sus 10 minutos: si se usa otro código, Ovenbird la registra con esa fecha y ningún usuario la va a ver como disponible (ver [Pruebas de punta a punta](#pruebas-de-punta-a-punta-e-interoperabilidad)). En la app se ingresa el código y se elige `OB-XXXX`; la app lee PRODUCT_ID y DEVICE_UID y activa la unidad (la unidad no recibe ningún token). Después, desde la app, hacer sonar el collar y cambiar el intervalo: los ACK tienen que llegar a la app.

## Variables de entorno

Los archivos `.env` no se suben a Git. Cada carpeta tiene su `.env.example`, sin valores reales, para copiar. Los ejemplos de esta tabla también son inventados.

**`.env` (raíz, lo usa Docker Compose)**

| Variable | Para qué sirve | Ejemplo |
|---|---|---|
| `POSTGRES_USER` | Usuario que crea el contenedor de PostgreSQL. | `tp_user` |
| `POSTGRES_PASSWORD` | Clave de ese usuario. | `una-clave-local` |
| `POSTGRES_DB` | Nombre de la base. | `tp_mascotas` |

**`backend/.env`**

| Variable | Obligatoria | Para qué sirve | Ejemplo |
|---|:---:|---|---|
| `PORT` | no (`3001`) | Puerto HTTP del backend. | `3001` |
| `DATABASE_URL` | **sí** | Conexión de Prisma a PostgreSQL. Con Docker, mismo usuario, clave y base que el `.env` raíz; con una base en la nube (Neon), su cadena de conexión con `?sslmode=require`. | `postgresql://tp_user:una-clave-local@localhost:5432/tp_mascotas` |
| `JWT_SECRET` | **sí** | Clave con la que se firman los JWT (HS256). Larga y aleatoria. | `<texto aleatorio de 64 caracteres>` |
| `JWT_EXPIRES_IN_S` | no (`3600`) | Vida del token, en segundos. | `3600` |
| `OVENBIRD_URL` | no | URL base de Ovenbird Cloud. | `https://iotplatform.ovenbirdconsulting.com.ar` |
| `OVENBIRD_CLIENT_ID` | **sí** | ID de cliente del proyecto de Ovenbird. | `<client-id-del-proyecto>` |
| `OVENBIRD_CLIENT_SECRET` | **sí** | Secreto del proyecto de Ovenbird. Solo lo conoce el backend, nunca el frontend. | `<client-secret-del-proyecto>` |
| `GPS_MAX_HDOP` | no (`5`) | HDOP máximo para considerar una lectura válida (variante de calidad de GPS). Es el valor por defecto: cada mascota puede tener el suyo (`PUT /pets/{petId}/gps-settings`). | `5` |
| `GPS_MAX_SPEED_KMH` | no (`60`) | Velocidad máxima entre dos puntos antes de marcar un salto (variante de calidad de GPS). Es el valor por defecto, igual que el anterior. | `60` |

Una variable vacía (`JWT_SECRET=`) cuenta como faltante. Para generar un `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

**`frontend/.env.local`**

Estas variables llegan al navegador, así que **ninguna es secreta**. Nunca poner acá `OVENBIRD_CLIENT_SECRET`. Next las lee al arrancar o compilar: después de cambiarlas hay que reiniciar `npm run dev`.

| Variable | Obligatoria | Para qué sirve | Ejemplo |
|---|:---:|---|---|
| `NEXT_PUBLIC_API_URL` | no (`http://localhost:3001/api/v1`) | URL del backend, con `/api/v1`. Cambiándola se usa el backend de otro grupo. | `http://localhost:3001/api/v1` |
| `NEXT_PUBLIC_OVENBIRD_URL` | no | URL de Ovenbird Cloud para `@ovenbird/react` (mapa y estado). | `https://iotplatform.ovenbirdconsulting.com.ar` |
| `NEXT_PUBLIC_USE_MOCKS` | no (`false`) | `true` = datos de prueba en el navegador, sin backend. | `false` |

## Decisiones de diseño

Estas son las principales del backend.

- **NestJS 10 y Prisma 6, no las últimas versiones.** `@ovenbird/node` declara compatibilidad solo con `@nestjs/common` 10, y NestJS 12 y Prisma 7 pasan a ESM y cambian las pruebas. Con estas versiones el proyecto sigue en CommonJS + Jest.
- **Un módulo por dominio y lo común en un solo lugar.** Los módulos son `auth`, `users`, `pets`, `devices`, `ovenbird`, `gps-quality`, `capabilities` y `prisma`. En `common/` están los errores (`AppProblem` y el filtro RFC 9457), la paginación y las validaciones reutilizables. La verificación de dueño de una mascota es una sola función: `findOwnedPetOrThrow`.
- **Autenticación con JWT propio.** El token lleva solo el ID del usuario. Un guard global exige token en todas las rutas, salvo las marcadas con `@Public()`: registro, login y `capabilities`. Las contraseñas se guardan con `bcrypt`. Un login con un email inexistente tarda lo mismo que uno con clave incorrecta, así no se puede averiguar qué emails están registrados.
- **Ovenbird detrás de un adaptador.** `OvenbirdGateway` es el único lugar que usa el SDK. Traduce sus errores a nuestro formato y resuelve dos límites de Ovenbird: `limit` va de 1 a 200, y el historial no tiene cursor. Por eso el historial se pide de a un día y, si un pedido vuelve lleno, se pide otra vez desde la hora del último punto recibido, para no perder puntos. Esto funciona porque Ovenbird devuelve primero los puntos más viejos (se verificó); el punto repetido se descarta, y si los 200 puntos tuvieran la misma hora se sigue 1 ms después, para no quedar en un bucle. Los errores del SDK se reconocen por nombre y no con `instanceof`, porque el módulo de NestJS del SDK trae su propia copia de las clases de error.
- **Qué collares ve cada usuario (`GET /devices`).** Ve los vinculados a sus mascotas y los libres que aparecieron en Ovenbird durante los 10 minutos de vigencia de algún código de emparejamiento suyo. La ventana se calcula con el `expiresAt` que da Ovenbird, así las dos puntas usan el mismo reloj que el `createdAt` del collar. Cuentan todos los códigos del usuario, no solo los vigentes: un collar emparejado que no se vinculó enseguida no desaparece de la lista.
- **Vincular un collar (`PUT /pets/{petId}/device`) exige poder verlo.** Solo se vincula un collar que el usuario ve en `GET /devices`: uno que apareció durante uno de sus códigos. Si no, la respuesta es `404 DEVICE_NOT_FOUND`, igual que para un collar que no existe, así no se revela que existe. Esto impide adueñarse de un collar ajeno conociendo solo su ID. La única excepción son los dispositivos virtuales de Ovenbird (`metadata.virtual = true`), que se vinculan sin código para poder probar. Un collar ya vinculado a otra mascota da `409 DEVICE_ALREADY_LINKED`, como pide el acuerdo común. Repetir el vínculo existente devuelve `200` sin consultar Ovenbird. Si dos pedidos chocan, decide el índice único de `deviceId` en la base.
- **Token del mapa (`POST /embed-token`).** El backend pide a Ovenbird un token de corta duración que solo sirve para los collares de las mascotas del usuario; el frontend lo usa con `@ovenbird/react` y nunca ve el `clientSecret`. Sin parámetros cubre todos los collares vinculados del usuario (hasta 50, los de sus mascotas más nuevas); con `petId`, el de esa mascota; con `deviceIds`, esos, y todos tienen que estar vinculados a mascotas del usuario (si no, `403 DEVICE_NOT_OWNED`, como pide el acuerdo común). Si vienen `petId` y `deviceIds` juntos, se verifican los dos y el token cubre ambos. `ttlS` se redondea y se limita a 1..3600 segundos (900 por defecto) en vez de rechazarse, para tolerar frontends de otros grupos.
- **El `deviceId` solo acepta letras, números, `-` y `_`.** El SDK lo pega en la URL de Ovenbird sin codificarlo. Con un `../` se podría llegar a otra ruta de Ovenbird con nuestras credenciales.
- **Recorrido del GPS desde el historial de Ovenbird.** Para `/gps-track` se usa la "opción A": el historial de Ovenbird, sin una tabla de lecturas propia. Cada consulta pide el rango y lo clasifica al responder. Como no se guarda ninguna clasificación, cambiar los umbrales cambia también el recorrido ya pasado. Antes de `from` se piden 10 minutos más, que no se devuelven: sirven para que el primer punto del rango tenga contra qué compararse y se pueda detectar un salto. El costo depende de cuántos puntos haya: Ovenbird devuelve hasta 200 por pedido y sin cursor. Con un reporte cada 15 s, 24 h son unos 30 pedidos (≈ 9 s) y 7 días, unos 204 (≈ 1 min). Por eso conviene pedir rangos cortos.
- **Calidad de la última lectura (`/gps-quality`) con un caché del día.** La calidad sale de la última `location` de `devices.status`. Los descartados del día (`filteredCount`) salen del historial desde las 00:00 hora argentina. Como el frontend refresca cada 30 s, el backend guarda en memoria los puntos del día de cada collar: la primera consulta trae todo el día y las siguientes piden solo lo nuevo, como mucho una vez cada 15 s por collar. Así, cada refresco cuesta dos pedidos a Ovenbird en vez de decenas. `lastFixAt` es la hora del fix tal como llega, aunque sea de hace años, para que el frontend pueda mostrar que la posición es vieja.
- **Parámetros estrictos en `/gps-track`.** `includeFiltered` solo acepta `true` o `false`: cualquier otro valor da `400`, en lugar de tomarse como `false` y esconder los descartados sin avisar. Una fecha con hora pero sin zona horaria se toma en UTC, así el resultado no depende de dónde corre el servidor.
- **Clasificador de calidad como funciones puras.** `src/gps-quality/classifier.ts` no depende de NestJS ni del SDK. Calcula la precisión (`hdop × 2,5` m), el nivel (`HIGH` a `NONE`, con fix 2D un nivel menos) y el filtro del recorrido, en este orden: sin fix o posición fuera de rango (`NO_FIX`), HDOP mayor que el umbral (`LOW_QUALITY`) y salto de velocidad (`JUMP`). El salto se mide contra el último punto **válido**, así el punto correcto que sigue a un salto no se descarta, y no se aplica si pasaron más de 10 minutos sin un punto válido. Una lectura sin HDOP no se descarta por falta de dato, y una sin `fix` pero con posición se toma como fix 3D, para no descartar collares de otros grupos que no lo mandan. Los umbrales son los de cada mascota (ver el punto siguiente) o, si no tiene, los de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH`.
- **Umbrales por mascota (`/gps-settings`), aplicados a todo el recorrido.** `PUT /pets/{petId}/gps-settings` guarda `maxHdop` (1 a 20) y `maxSpeedKmh` (5 a 150) en la tabla `GpsSettings`; el campo que no viene queda como estaba. Sin fila, `GET` devuelve los del `.env` con `updatedAt: null` (nunca se cambiaron). Como la opción A no guarda clasificaciones, el cambio vale para **todo** el recorrido, también el ya pasado, y para los descartados del día, desde la consulta siguiente (el caché del día guarda puntos sin clasificar). El documento de la variante dice lo contrario ("solo las lecturas nuevas"): la diferencia está explicada en Swagger y en el formulario. Para la demo es lo que conviene: se cambia un umbral y se ve el efecto en el recorrido. No hace falta que la mascota tenga collar.

Y estas, del frontend:

- **Estética cálida, con los colores de significado aparte.** Fondo crema, tarjetas blancas muy redondeadas con sombra suave, títulos en Fredoka y texto en Nunito (las dos con `next/font`, servidas por la propia app), botones tipo píldora y un logo propio en SVG (un pin con una huella, también como ícono de la pestaña). El rojo coral es solo de la marca: logo, títulos y botón principal; los botones secundarios son neutros. Los pasteles (celeste, rosa, amarillo manteca, menta) solo decoran: tarjetas de "Mis mascotas" (cada mascota con su color fijo), avatares y círculos de íconos. Lo que tiene significado usa otros colores y siempre lleva texto y una forma: precisión alta/media/baja/sin dato en verde, amarillo, rojo frambuesa y gris (borde grueso, punto y etiqueta), conectado/sin señal con un punto o un rombo, avisos en ámbar con ⚠, errores en frambuesa con un "!" y confirmaciones en verde con ✓. El modo oscuro es una versión marrón cálida (no gris). Contraste revisado con WCAG AA en los dos modos (texto ≥ 4,5:1; bordes de campos y foco ≥ 3:1). Los mapas no cambian por dentro, solo su marco. El login y el registro van en dos columnas: a la izquierda un panel coral (más oscuro en modo oscuro) con el logo, una frase en Fredoka y una ilustración propia en SVG (un perro con collar y el pin del mapa); a la derecha, el formulario en una tarjeta blanca. En el celular el panel va arriba, más bajo y sin ilustración. Esas dos pantallas no muestran la barra lateral (el logo está en el panel, que lleva a `/`); el enlace a "Diagnóstico" queda debajo del formulario.
- **Pantallas con sesión como panel de control.** Una barra lateral coral fija a la izquierda (logo y nombre arriba; con sesión, un saludo con un avatar propio y el nombre del usuario; Mis mascotas, Mapa y Diagnóstico con sus íconos, y abajo "Salir"; la sección actual en blanco y con `aria-current`) y, en el área principal, una franja coral con el título y la acción principal, y tarjetas blancas debajo. Mapa y Recorrido van en dos columnas desde 1024 px: el mapa a la izquierda y la lista de mascotas, o el resumen y los umbrales, a la derecha. En el celular (< 768 px) la barra lateral pasa a ser una barra de íconos fija abajo, y el contenido deja lugar para que no quede tapado. En modo oscuro la barra y la franja usan el coral oscuro del panel del login. Los mapas siguen sin cambios por dentro: su marco avisa a Leaflet cuando cambia de ancho.
- **Mascotas con un dibujo de su especie.** Sin foto, cada mascota se muestra con una silueta blanca propia en SVG (gato, perro o, para cualquier otra especie, la huella del logo), en vez de la inicial. En "Mis mascotas" la silueta o la foto va en un cuadrado con el color de la especie (gato amarillo, perro celeste, otro verde oliva), que se repite solo en los botones "Collar" y "Editar"; "Borrar" va relleno en frambuesa con texto blanco. El texto de esos botones es marrón oscuro, con contraste AA en claro y oscuro.

- **Next.js 14, no la última versión.** `@ovenbird/react` 1.0.0 solo admite React 18, y el App Router de Next 15 y 16 exige React 19. Se usa 14.2.35, el último parche de la rama 14. `npm audit` marca problemas de Next 14 que solo se corrigieron en Next 16. La mayoría afecta funciones que este frontend no usa: optimización de imágenes, Server Actions, middleware y rewrites. Conviene revisarlo antes de desplegar en un servidor público.
- **Un solo cliente de la API (`src/lib/api.ts`).** Todas las pantallas llaman al backend por ahí. Agrega el token, arma la URL con `NEXT_PUBLIC_API_URL` y convierte cualquier falla en un `ApiError` con `title`, `detail`, `code` y `errors`. También tolera backends de otros grupos que no respeten del todo el formato RFC 9457. Si un pedido con token recibe `401`, cierra la sesión.
- **Sesión en un solo lugar.** El token vive en `localStorage` (`src/lib/session.ts`) y `SessionProvider` guarda el usuario de `GET /auth/me` y las variantes de `GET /capabilities`. Al recargar la página se recuperan del token guardado. La sesión se cierra con "Salir", con un `401` de la API o desde otra pestaña, y las pantallas protegidas (`RequireAuth`) llevan al login. Después de entrar se vuelve a la pantalla pedida (`?next=`), solo si es una ruta interna.
- **Variantes según el backend.** `useHasVariant('gps-quality')` es `true` solo si el backend anunció la variante. Si `/capabilities` responde `404` (o falla), se toma `variants = []` y la app funciona en modo base, sin pantallas de variantes. En el registro se aceptan los dos códigos de email repetido del acuerdo: `EMAIL_ALREADY_EXISTS` y `EMAIL_TAKEN`.
- **Datos de prueba con la misma ruta de código.** Con `NEXT_PUBLIC_USE_MOCKS=true`, el cliente le pide la respuesta a `src/lib/mocks` en vez de a `fetch`, y recibe un `Response` de verdad. Así los errores y los `204` pasan por el mismo código que con el backend real. Los datos de prueba se cargan con un `import()` dinámico y no entran al bundle si no se usan.
- **Edición de mascotas sin pisar datos.** `PATCH /pets/{id}` manda solo los campos que cambiaron en el formulario; un campo opcional que se vacía va como `null`. Así, una fecha de nacimiento cargada por otro frontend en un formato que el selector de fecha no puede mostrar se conserva si no se toca. Una especie fuera de `dog`/`cat`/`other` también se conserva: aparece como una opción más.
- **Collar por mascota.** El vínculo se maneja desde la pantalla de cada mascota (`/mascotas/{id}/collar`), porque `PUT /pets/{petId}/device` necesita la mascota. La lista muestra todo lo que devuelve `GET /devices`: los collares libres tienen el botón "Vincular" y los ya vinculados dicen a qué mascota pertenecen. El backend decide qué collares ve cada usuario, y el frontend no filtra nada por su cuenta. Cada `409` del acuerdo tiene su propio mensaje: el collar ya tiene otra mascota (`DEVICE_ALREADY_LINKED`) o la mascota ya tiene otro collar (`PET_ALREADY_HAS_DEVICE`). Un `409` con otro código, de otro backend, muestra el `detail` que mandó ese backend.
- **Mapa con `@ovenbird/react`, sin el recorrido de Ovenbird.** `/mapa` usa `OvenbirdProvider` y `DeviceMap` con un solo token para todos los collares del usuario. El primer token se pide antes de montar el mapa, para saber si el usuario tiene collares (`409 NO_LINKED_DEVICES` → mensaje para vincular uno, no un error), y se le entrega al SDK en su primer pedido; los siguientes se piden al backend cuando vencen. `getToken` es siempre la misma función: si cambiara, el SDK volvería a armar el mapa y la conexión en vivo. No se usa `showTrail`, porque esa línea dibuja el historial de Ovenbird sin filtrar, con los saltos que nuestra variante tiene que esconder.
- **Unidad y collar por separado.** El `online` de Ovenbird es el de la **unidad** (su conexión con la app y la nube). Que el collar le hable a la unidad lo dice el DP `collar_online`. La ficha muestra las dos cosas por separado y su título nunca dice "En línea" si el collar está desconectado: dice "Collar sin señal". Si la unidad está en línea y no llega `collar_online`, dice "Unidad en línea". "En línea" solo aparece con la unidad y el collar conectados y una posición reciente.
- **Círculo de precisión sin rearmar el mapa.** `DeviceMap` acepta círculos (`zones`), pero de un solo color, y cada vez que cambian destruye y vuelve a crear el mapa entero (se pierde el zoom). Por eso el color del nivel va en el indicador, y el círculo solo cambia cuando cambia de verdad: el radio (`accuracyM` redondeado a metros) cambió al menos 2 m o un 25 %, o la posición se movió más de 20 m. El refresco de 30 s con la misma lectura no toca el mapa.
- **Recorrido en un mapa propio, solo con datos de nuestro backend.** `DeviceMap` solo sabe dibujar el historial crudo de Ovenbird, sin filtrar. El recorrido usa Leaflet directo (`leaflet` 1.9.4, la misma versión que trae `@ovenbird/react`, así hay una sola copia) con los puntos de `/gps-track`. El mapa se crea una vez y se carga solo en esa pantalla. Siempre se piden también los descartados (`includeFiltered=true`), así el interruptor "Mostrar descartados" no vuelve a hacer un pedido que puede tardar un minuto.
- **Umbrales dentro del recorrido.** El formulario de umbrales está en la pantalla "Recorrido" porque es donde se ve su efecto: al guardar se vuelve a pedir el mismo rango (las mismas fechas, no "la última hora" de ese momento), así la comparación es justa. Los números se escriben con coma o punto y se validan con los rangos del backend antes de enviar.
- **`useDeviceStatus` una sola vez por collar.** Cada llamada abre su propia conexión en vivo con Ovenbird. La ficha de estado y el indicador de precisión usan la misma.

Y estas, del firmware:

- **Trama común y validación estricta.** Collar y unidad comparten `common/Protocol.h`: trama `AA 55` en big-endian con CRC-16/CCITT-FALSE. Toda trama recibida pasa los 7 pasos del acuerdo en orden (SYNC, VER, LEN, CRC, TYPE, `DEV_ID`, cuerpo); los TLV desconocidos o con otro largo se saltean sin error, así un collar de otro grupo funciona aunque no mande nuestros TLV (`0x20` común y `0x21` propio).
- **`DEV_ID` de configuración.** El collar vinculado es una constante de `unit/Config.h` (`0x0201`, Grupo 2, collar 1, valor de prueba), no se aprende de la primera trama: con varios collares en el aire, la unidad podría quedarse con uno ajeno. Las tramas de otro `DEV_ID` se descartan en silencio.
- **Duplicados por `SEQ`.** Se recuerdan los últimos 4 `SEQ` válidos; una telemetría con REINICIO = 1 limpia ese historial, como dice el acuerdo común (el collar vuelve a 0 al reiniciarse).
- **`collar_online` con el criterio común.** En línea al recibir una trama válida; fuera de línea tras `max(2 × intervalo + 30 s, 60 s)` sin tramas. El intervalo se conoce solo cuando el collar confirma un SET_INTERVAL y se olvida si se reinicia; sin intervalo, 60 s (360 s si el collar avisa modo ahorro).
- **RSSI y SNR del último paquete**, sin suavizar (`LINK_EMA_SHIFT = 0` en `Config.h`; con N > 0 pasa a ser una media móvil).
- **Filtro de la variante en la unidad.** Publica fix 0 (sin posición) si el collar no tiene fix, la posición tiene más de 30 s, está fuera de rango, hay menos de 4 satélites, el HDOP pasa de 5, el collar informa un motivo de rechazo en su TLV `0x21` o el salto es imposible (más de 15 m/s, con 10 m de tolerancia). Son los mismos umbrales que el collar y que `GPS_MAX_HDOP` del backend.
- **Comandos de la app al collar.** La unidad traduce el COMMAND BLE a un comando LoRa con su propio `CMD_ID`, manda uno a la vez y lo reintenta hasta 4 veces, uno por segundo. Un `cmd_id` repetido devuelve el resultado anterior sin volver a transmitir. El ACK LoRa se traduce al BLE: OK → 0, UNSUPPORTED → 2 y, como BLE no tiene códigos para ellos, INVALID_PARAM → 2 y FAILED → 3. Sin respuesta, 3. Cola llena, 1. Los argumentos fuera de rango se rechazan en la unidad, sin gastar aire.
- **`REQUEST_TELEMETRY` propio.** La unidad pide una telemetría al arrancar y cada vez que se conecta la app, como mucho una cada 10 s.
- **Sin hora inventada.** `LOCATION.ts` va en 0 ("desconocida"): la unidad no tiene reloj y el TLV `0x22` (hora del fix) no está definido en el acuerdo. El backend usa entonces la hora de registro de Ovenbird.
- **Hardware aislado.** El radio está detrás de `Radio.h` (`RadioLoRa` para el SX1278, `RadioSim` por el puerto serie) y el BLE, en `BleLink.h`, el único archivo que conoce NimBLE. Lo demás (trama, perfil BLE, filtros, cola de comandos, estado del enlace) es código puro que se prueba en la PC. `build.sh` elige el destino (`wokwi`, `wokwi-ovenbird`, `placa`) sin editar `Config.h`.
- **`wokwi-ovenbird` como sustituto de la app.** Wokwi no simula Bluetooth, así que en la simulación la unidad sube a Ovenbird por Wi-Fi lo mismo que subiría la app. La subida corre en una tarea aparte para no frenar la recepción del collar.

## Justificación de los requisitos no funcionales

Cubre el backend, el frontend y la variante de calidad de GPS (clasificador, rutas `/gps-quality`, `/gps-track` y `/gps-settings`, y sus pantallas). Todo está probado con Ovenbird simulado y datos de prueba, y de punta a punta con nuestro firmware simulado en Wokwi (ver [Pruebas de punta a punta e interoperabilidad](#pruebas-de-punta-a-punta-e-interoperabilidad)). Los del firmware están al final, en [Firmware](#firmware-1).

- **Interoperabilidad.** El backend respeta el contrato común de los 8 grupos, así cualquier frontend puede usarlo cambiando solo la URL: prefijo `/api/v1`, JSON en inglés y `camelCase`, IDs como texto, fechas ISO 8601 en UTC, paginación `{ data, meta }` y `GET /capabilities`. Swagger documenta cada ruta, con sus códigos de error. Del otro lado, el frontend toma la URL del backend de una sola variable (`NEXT_PUBLIC_API_URL`). Si otro backend no devuelve RFC 9457, el frontend igual muestra un error legible. Si no tiene `/capabilities` o no anuncia `gps-quality`, el frontend oculta las pantallas de la variante, no llama a sus rutas y sigue funcionando (hay pruebas de ese caso). Si un backend que sí la anuncia devuelve valores raros (un nivel desconocido, fechas inválidas), el frontend los toma como "sin dato" en vez de romperse.
- **Usabilidad en celular y escritorio.** El diseño base arranca por el celular y se amplía en pantallas grandes. Los botones miden al menos 44 px de alto. Hay modo oscuro automático. Las animaciones (el perro y el pin del login, y la silueta de las tarjetas de "Mis mascotas" al pasar el mouse) se apagan si el sistema pide reducir el movimiento (`prefers-reduced-motion`). Los colores pasan WCAG AA en los dos modos, el foco del teclado se ve siempre (un contorno grueso del color del texto) y ningún estado se indica solo con color: el nivel de precisión, la conexión, los avisos, los errores y las confirmaciones llevan además texto y un punto, un borde o un símbolo. La carga y los errores se muestran con dos componentes reutilizables (`Loading` y `ErrorMessage`), así todas las pantallas los muestran igual. Los formularios validan en el navegador antes de enviar, muestran los errores debajo de cada campo (también los `errors[]` que devuelve el backend) y marcan los campos con `aria-invalid` para los lectores de pantalla. Las acciones que no se pueden deshacer, o que cortan algo en uso (borrar una mascota, desvincular un collar), piden confirmación en un diálogo propio, usable con teclado (`Escape` cancela y el foco vuelve al botón), en lugar de `window.confirm`.
- **Errores uniformes (RFC 9457).** Todas las respuestas de error son `application/problem+json` con `{ type, title, status, detail, code }`. Un filtro global se encarga de esto, así no depende de cada ruta. Los errores de validación salen como `400 VALIDATION_ERROR` con la lista de campos. Un error inesperado sale como `500 INTERNAL_ERROR` sin detalles internos: el detalle va solo al log. Los errores de Ovenbird se traducen (`404`, `422`, `429`, `502`) sin copiar sus mensajes.
- **Aislamiento entre usuarios.** Un recurso de otro usuario responde `404`, nunca `403`, así no se revela que existe. El filtro por dueño va en la misma consulta a la base. Lo mismo vale para los collares: un usuario no ve ni puede vincular los que no emparejó, ni pedir un token de mapa para collares que no están en sus mascotas.
- **Manejo de secretos.** Las credenciales viven solo en archivos `.env`, que Git ignora; los `.env.example` no tienen valores reales. El `clientSecret` de Ovenbird solo lo usa el backend; el frontend recibe para el mapa un token de corta duración (15 minutos por defecto, máximo 1 hora) limitado a los collares del usuario. Las contraseñas se guardan con `bcrypt` y nunca salen en una respuesta. Los logs no incluyen contraseñas, tokens ni secretos.
- **Configurabilidad.** Los umbrales del filtro de calidad no están en el código: los valores por defecto salen del `.env` (`GPS_MAX_HDOP`, `GPS_MAX_SPEED_KMH`) y cada mascota puede tener los suyos, cambiados desde la pantalla "Recorrido" (`PUT /pets/{petId}/gps-settings`), con efecto inmediato y sin reiniciar nada.
- **Validación de entradas.** Cada body, query y parámetro pasa por un DTO validado. Los campos que no están declarados se descartan, por ejemplo un `deviceId` en `PATCH /pets`. La configuración también se valida al arrancar.
- **Desacople y mantenibilidad.** Ovenbird está detrás de un adaptador (`OvenbirdGateway`). Si cambia el SDK o su forma de errores, se toca un solo módulo, y el resto del backend se puede probar sin Ovenbird. Cada dominio es un módulo NestJS y no hay lógica duplicada.
- **Tolerancia a fallas de enlace (pérdida o demora visible).** La ficha del mapa siempre dice hace cuánto llegó la última posición, y los "hace N min" se recalculan solos aunque no lleguen datos nuevos. Si la posición es vieja, se marca con un aviso aunque la conexión diga estar bien. Es vieja si pasó más del plazo del criterio común de `collar_online` (`max(2 × intervalo + 30 s, 60 s)`), cuando la unidad informa su intervalo, o más de 5 minutos si no lo informa. Si la última lectura llegó sin fix, se avisa que el mapa sigue mostrando la posición anterior. Cuando el collar deja de hablarle a la unidad (`collar_online = false`) o la unidad se desconecta, la ficha lo dice con la última vez visto. La conexión en vivo del SDK se reconecta sola. El indicador de precisión usa el mismo plazo: una `lastFixAt` vieja (el collar simulado de la app manda una de 2024) se muestra como "Posición vieja", y una en el futuro avisa que el reloj del collar puede estar mal. Si un refresco falla, el indicador conserva el último dato y avisa que no se pudo actualizar.
- **Carga acotada sobre Ovenbird.** Las consultas de la calidad de GPS que se repiten (el indicador se refresca cada 30 s) no vuelven a pedir el historial del día: un caché en memoria pide solo lo nuevo, como mucho una vez cada 15 s por collar, aunque haya varias pantallas abiertas. Si dos llegan juntas, comparten el pedido. Del lado del frontend, nunca hay dos pedidos de `/gps-quality` en curso por pantalla, y el recorrido abre con la última hora (2 pedidos a Ovenbird) en vez de las 24 h por defecto del backend (unos 30). La memoria de ese caché también está acotada: guarda solo el día en curso, descarta los collares que no se consultan hace 15 minutos (por ejemplo, uno desvinculado) y no pasa de 50 collares. El historial se pide de a una parte por vez, para no gatillar el límite de pedidos de Ovenbird.
- **Robustez ante concurrencia y fallas.** El vínculo collar ↔ mascota está protegido por un índice único, así dos pedidos simultáneos no pueden dejar un collar en dos mascotas. Repetir un vínculo existente no cambia nada (idempotente). El SDK reintenta los errores de red, los `5xx` y los `429`. Si Ovenbird no responde, la API devuelve `502` en vez de colgarse o filtrar el error.
- **Pruebas automáticas.** Cada paso del backend trae pruebas Jest de su servicio y de sus rutas HTTP. El SDK de Ovenbird está **simulado** y la base se reemplaza por tablas en memoria, así las pruebas corren sin red ni Docker. Además, cada paso se probó a mano contra PostgreSQL y, cuando correspondía, contra el dispositivo virtual de Ovenbird.

### Firmware

- **Recuperación.** Collar y unidad tienen watchdog: si el programa se cuelga, la placa se reinicia sola. Si el radio no arranca, la unidad lo reintenta cada 5 s sin dejar de funcionar. Cuando el celular se desconecta, la unidad vuelve a anunciarse por BLE sola. En `wokwi-ovenbird`, la tarea de red reconecta el Wi-Fi y reintenta el envío con el dato más nuevo.
- **Estado seguro.** FIND_ME se apaga solo al vencer su tiempo, aunque no llegue ninguna orden más. Sin una posición confiable la unidad publica fix 0, y sin hora real manda `ts = 0`: nunca publica una posición o una hora inventada.
- **Estabilidad y recursos acotados.** Buffers, colas e historiales son de tamaño fijo (trama de 64 bytes como máximo, 4 `SEQ`, 4 comandos de la app + 1 propio); no se usa memoria dinámica en la recepción.
- **Integridad.** CRC-16 y validación en 7 pasos de cada trama, descarte de duplicados por `SEQ` y filtro de posiciones imprecisas o con saltos imposibles. Una trama mal formada se descarta sin dejar datos a medias.
- **Trazabilidad.** Cada telemetría lleva el `SEQ` del collar (con REINICIO al reiniciarse), cada comando un `CMD_ID`, y la unidad numera sus propios reportes en `STATUS.seq`.
- **Tolerancia a fallas de enlace.** `collar_online` con el criterio común, comandos con hasta 4 envíos y un ACK "sin respuesta del collar" (3) cuando se agotan, así la app siempre recibe una respuesta. La pérdida se ve en la app y en el frontend (collar sin señal, hace cuánto llegó la última posición).
- **Entradas no confiables.** Lo que llega por LoRa y lo que escribe la app por BLE se valida por largo y rango antes de usarse; el callback de BLE solo encola, nunca ejecuta.
- **Secretos e identidad.** No hay claves en el código ni en los proyectos de Wokwi: el `DEV_ID` es un valor de prueba y el `bridgeToken` de la simulación va en `OvenbirdSim.local.h`, que Git ignora. En la placa, la identidad de la unidad es su MAC Bluetooth, que se lee del chip, y el token queda en la app.
- **Independencia.** Radio, BLE y red están detrás de `Radio.h`, `BleLink.h` y `OvenbirdSim.h`; el resto es código puro, por eso se prueba en la PC y corre igual en Wokwi y en la placa.
- **Configurabilidad.** Pines, `DEV_ID`, umbrales y tiempos viven en cada `Config.h`; el destino se elige con `build.sh` sin tocar el código.
- **Verificabilidad.** Pruebas en la PC con los vectores oficiales del perfil BLE y de la trama, y la simulación de punta a punta collar → unidad → Ovenbird en Wokwi.
- **Eficiencia del canal.** Un solo comando en el aire a la vez y `REQUEST_TELEMETRY` como mucho uno cada 10 s.
- **Diagnóstico.** La unidad escribe líneas `#` por el puerto serie (tramas descartadas, duplicadas, comandos, enlace) sin coordenadas, MAC ni tokens; en el modo binario, el estado se ve en el OLED.

## Pruebas de punta a punta e interoperabilidad

Hechas el 29/11.

- **Punta a punta con nuestro firmware: funcionó.** El collar y la unidad corrieron simulados en Wokwi. La unidad, compilada con `UNIT_TARGET=wokwi-ovenbird`, sube los datos a Ovenbird por Wi-Fi, porque Wokwi no simula Bluetooth. Se emparejó con un código generado por nuestro frontend (canjeado con `POST /v1/app/pair` y un `uid` nuevo). El collar apareció en "Collares disponibles", se vinculó a una mascota, y se vieron la posición en vivo en el mapa, el indicador de precisión y el recorrido filtrado, todo con la hora actual. El camino con Bluetooth (unidad → app → nube) está implementado en el firmware para la placa, pero no se probó porque no tuvimos una placa ESP32.
- **Prueba cruzada: nuestro frontend con el backend del Grupo 3 (`link-loss-zones`).** Alcanzó con cambiar `NEXT_PUBLIC_API_URL`. Funcionaron `/capabilities`, CORS, los errores RFC 9457, el registro, el login, las mascotas y `GET /devices` con el formato común. Las pantallas de calidad de GPS no aparecen, porque ese backend no anuncia la variante `gps-quality`. El vínculo del collar no se pudo probar ahí por el problema del re-emparejamiento (ver abajo). La prueba al revés (el frontend del Grupo 3 con nuestro backend) no se hizo.
- **Riesgo conocido: re-emparejamiento.** Un collar solo aparece como disponible si Ovenbird lo creó durante los 10 minutos de vigencia de un código. La app Ovenbird Smart en modo simulado reutiliza siempre el mismo dispositivo (`OB-EE10`, creado el 26/11), y Ovenbird conserva su fecha de creación, así que con un código nuevo no aparece, ni en nuestro backend ni en el del Grupo 3, que documenta lo mismo. En Wokwi se resolvió emparejando con un `uid` nuevo. Con la placa real el `uid` es la MAC Bluetooth, así que una placa ya emparejada antes tendría el mismo problema.
- **Seguridad de la simulación.** El `bridgeToken` de la unidad va en `OvenbirdSim.local.h`, que Git ignora, y nunca en el proyecto público de Wokwi. Como el gateway público de Wokwi puede ver el tráfico, el token que se usa es el de un dispositivo de prueba.
- **Sin probar:** lecturas malas con el simulador de la cátedra (`lora-unit --chaos`), la placa ESP32 real con Bluetooth y la prueba cruzada al revés.
