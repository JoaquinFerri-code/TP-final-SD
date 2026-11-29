# TP final IoT · Grupo 2 · Calidad de GPS

## Descripción de la variante

_Pendiente_

## Arquitectura

_Pendiente (diagrama)._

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

Rutas implementadas hasta ahora:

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
   npm run build
   npm run start
   ```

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

_Pendiente._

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
| `DATABASE_URL` | **sí** | Conexión de Prisma a PostgreSQL. Mismo usuario, clave y base que el `.env` raíz. | `postgresql://tp_user:una-clave-local@localhost:5432/tp_mascotas` |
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

El registro completo, con fechas, está en la sección "Decisiones tomadas" de [`PLAN.md`](PLAN.md). Estas son las principales del backend.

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

- **Next.js 14, no la última versión.** `@ovenbird/react` 1.0.0 solo admite React 18, y el App Router de Next 15 y 16 exige React 19. Se usa 14.2.35, el último parche de la rama 14. `npm audit` marca problemas de Next 14 que solo se corrigieron en Next 16. La mayoría afecta funciones que este frontend no usa: optimización de imágenes, Server Actions, middleware y rewrites. Hay que revisarlo antes de desplegar (paso I2).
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

## Justificación de los requisitos no funcionales

Solo lo que ya está resuelto. Del frontend, por ahora están el esqueleto, la sesión (login, registro y capacidades), las pantallas de mascotas, el emparejamiento y vínculo del collar, el mapa en vivo con el estado del collar y las pantallas de calidad de GPS. De la variante de calidad de GPS están el clasificador, sus rutas (`/gps-quality`, `/gps-track` y los umbrales en `/gps-settings`) y sus pantallas, probadas con Ovenbird simulado y datos de prueba, y de punta a punta con nuestro firmware simulado en Wokwi (ver [Pruebas de punta a punta e interoperabilidad](#pruebas-de-punta-a-punta-e-interoperabilidad)).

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

## Pruebas de punta a punta e interoperabilidad

Hechas el 29/11. El detalle está en el paso I1 de [`PLAN.md`](PLAN.md).

- **Punta a punta con nuestro firmware: funcionó.** El collar y la unidad corrieron simulados en Wokwi. La unidad, compilada con `UNIT_TARGET=wokwi-ovenbird`, sube los datos a Ovenbird por Wi-Fi, porque Wokwi no simula Bluetooth. Se emparejó con un código generado por nuestro frontend (canjeado con `POST /v1/app/pair` y un `uid` nuevo). El collar apareció en "Collares disponibles", se vinculó a una mascota, y se vieron la posición en vivo en el mapa, el indicador de precisión y el recorrido filtrado, todo con la hora actual. El camino con Bluetooth (unidad → app → nube) está implementado en el firmware para la placa, pero no se probó porque no tuvimos una placa ESP32.
- **Prueba cruzada: nuestro frontend con el backend del Grupo 3 (`link-loss-zones`).** Alcanzó con cambiar `NEXT_PUBLIC_API_URL`. Funcionaron `/capabilities`, CORS, los errores RFC 9457, el registro, el login, las mascotas y `GET /devices` con el formato común. Las pantallas de calidad de GPS no aparecen, porque ese backend no anuncia la variante `gps-quality`. El vínculo del collar no se pudo probar ahí por el problema del re-emparejamiento (ver abajo). La prueba al revés (el frontend del Grupo 3 con nuestro backend) no se hizo.
- **Riesgo conocido: re-emparejamiento.** Un collar solo aparece como disponible si Ovenbird lo creó durante los 10 minutos de vigencia de un código. La app Ovenbird Smart en modo simulado reutiliza siempre el mismo dispositivo (`OB-EE10`, creado el 26/11), y Ovenbird conserva su fecha de creación, así que con un código nuevo no aparece, ni en nuestro backend ni en el del Grupo 3, que documenta lo mismo. En Wokwi se resolvió emparejando con un `uid` nuevo. Con la placa real el `uid` es la MAC Bluetooth, así que una placa ya emparejada antes tendría el mismo problema.
- **Seguridad de la simulación.** El `bridgeToken` de la unidad va en `OvenbirdSim.local.h`, que Git ignora, y nunca en el proyecto público de Wokwi. Como el gateway público de Wokwi puede ver el tráfico, el token que se usa es el de un dispositivo de prueba.
- **Sin probar:** lecturas malas con el simulador de la cátedra (`lora-unit --chaos`), la placa ESP32 real con Bluetooth y la prueba cruzada al revés.
