# PLAN · Backend y Frontend · Grupo 2 (Calidad de GPS)

Plan paso a paso para construir el **backend (NestJS)** y el **frontend (Next.js)** del TP final.
Cada paso es **autocontenido**: una persona o una IA puede hacerlo leyendo solo este archivo y los documentos que el paso indica, sin recordar conversaciones anteriores.

> El firmware (collar y unidad) lo hace el otro subgrupo y **no está en este plan**.

---

## 0. Cómo usar este plan

1. Elegí el próximo paso **⬜ pendiente** cuyas dependencias estén en ✅.
2. Cambiá su estado a 🔄 y poné tu nombre en "Responsable".
   - La reserva se sube enseguida: al pasar un paso a 🔄, hacer commit y push solo de ese cambio antes de empezar a trabajar.
   - Un paso en 🔄 con el nombre de otra persona no se toca sin preguntarle.
   - Si dejás un paso a medias, volvelo a ⬜ (o dejalo en 🔄 con una nota de qué falta) y subilo.
   - Orden a seguir para elegir el próximo paso: B1, B2, B3, B4, B5, B6, F1, F2, F3, F4, F5, B7, B8, F6, B9, I1, I2.
3. En una sesión nueva de Claude Code (o después de `/clear`), escribí:
   > Leé `CLAUDE.md` y `PLAN.md`. Hacé el **paso X** y nada más. Al terminar, marcalo como ✅ en `PLAN.md` y anotá en "Decisiones tomadas" lo que hayas decidido.
4. Se trabaja directo en main, con un commit de reserva y uno de trabajo por paso.
5. Si un paso contradice los documentos de `docs/`, **mandan los documentos**: anotalo y avisá al grupo.
6. Al terminar un paso, actualizar en `README.md` las secciones afectadas (cómo ejecutar, variables, decisiones de diseño, requisitos no funcionales).

**Estados:** ⬜ pendiente · 🔄 en curso · ✅ terminado · ⛔ bloqueado

**Roles:**
- **P1 · Backend base**: estructura, autenticación y mascotas.
- **P2 · Backend Ovenbird y variante**: SDK, dispositivos, token del mapa y calidad de GPS.
- **P3 · Frontend**: todas las pantallas.

---

## 1. Reglas fijas (se copian a `CLAUDE.md`)

### 1.1 Documentos que mandan (en este orden)
1. `docs/ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`, **Parte II** (contrato REST común entre los 8 grupos).
2. `docs/API_Calidad_GPS.md` (endpoints y reglas de nuestra variante).
3. Este plan.

Si algo no está definido, elegir lo más simple, anotarlo en "Decisiones tomadas" y avisar. No inventar campos ni rutas comunes.

### 1.2 Tecnologías
| Parte | Elección |
|---|---|
| Backend | NestJS + TypeScript, puerto `3001` |
| Base de datos | PostgreSQL 16 (Docker Compose) + Prisma |
| Autenticación | JWT propio (`@nestjs/jwt` + `passport-jwt`), contraseñas con `bcrypt` |
| Validación | `class-validator` + `class-transformer` |
| Documentación | `@nestjs/swagger` en `/api/docs` y `/api/docs-json` |
| Pruebas | Jest, con el SDK de Ovenbird **simulado** (mock) |
| Frontend | Next.js (App Router) + TypeScript, puerto `3000` |
| SDK Ovenbird | `@ovenbird/node` y `@ovenbird/react` (no están en npm; se instalan por URL, ver 1.6) |

### 1.3 Contrato REST (resumen del acuerdo común)
- Prefijo `/api/v1`. JSON en inglés y `camelCase`. IDs siempre `string`. Fechas ISO 8601 UTC (`Z`).
- Auth: `Authorization: Bearer <accessToken>`.
- Paginación: `?page=1&limit=20` (`limit` 1..100) → `{ data: [...], meta: { page, limit, total } }`.
- Errores RFC 9457: `Content-Type: application/problem+json`, cuerpo `{ type, title, status, detail, code, errors? }`. `code` en `UPPER_SNAKE_CASE`.
- `app.enableCors()` y `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true })`.
- Recurso ajeno → `404` (nunca `403` que revele que existe).
- `GET /api/v1/capabilities` → `{ "apiVersion": "1", "variants": ["gps-quality"] }`.
- Rutas de la variante marcadas en Swagger con la extensión `x-variant: gps-quality`.

### 1.4 Seguridad
- Secretos solo en `.env` (ignorado por Git). Cada carpeta tiene su `.env.example` sin valores reales.
- El frontend **nunca** conoce `OVENBIRD_CLIENT_SECRET` ni llama a Ovenbird salvo con `@ovenbird/react`.
- El backend habla con Ovenbird **solo** mediante `@ovenbird/node`, y siempre a través del módulo `ovenbird` (paso B4).
- Los logs no incluyen contraseñas, tokens, `clientSecret` ni emails completos.

### 1.5 Calidad
- Un módulo NestJS por dominio: `auth`, `users`, `pets`, `devices`, `ovenbird`, `gps-quality`, `capabilities`, `prisma`.
- DTOs validados en toda entrada (body, query, params).
- Sin código duplicado: errores, paginación y verificación de dueño viven en un solo lugar (`common/`).
- Cada paso de backend entrega pruebas Jest de su servicio.
- Hacer **solo** el paso pedido. No tocar `firmware/`.

### 1.6 Notas de entorno
- SDK de nube: `npm install https://iotplatform.ovenbirdconsulting.com.ar/descargas/ovenbird-node-1.0.0.tgz`
- SDK de React: `npm install https://iotplatform.ovenbirdconsulting.com.ar/descargas/ovenbird-react-1.0.0.tgz` (en Next.js, agregar `@ovenbird/react` a `transpilePackages`).
- **Windows/PowerShell:** si `npm` da "la ejecución de scripts está deshabilitada", usar `npm.cmd` o ejecutar una vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

---

## 2. Datos verificados de Ovenbird (no hace falta volver a buscarlos)

Comprobado el 23/11/2026 con el dispositivo virtual y el código del SDK `@ovenbird/node` 1.0.0.

### 2.1 Métodos del SDK `@ovenbird/node`
```ts
ob.devices.list({ limit?, cursor? })            // → { items: Device[], nextCursor? }
ob.devices.status(deviceId)                     // → { deviceId, online, lastSeenAt, dps: { [dp]: { value, ts } } }
ob.devices.history(deviceId, { dp, from?, to?, limit?, everyS? })  // → Array<{ ts: Date, value }>
ob.pairing.createCode({ label? })               // → { code, expiresAt }  (vale 10 min, un solo uso)
ob.embed.createToken({ deviceIds, ttlS? })      // → { token, expiresAt }  (1..50 dispositivos, ttlS 1..3600, default 900)
ob.commands.send(deviceId, { dps, ttlS? }) / get / waitForAck
ob.events.subscribe({ types?, deviceId?, onEvent, onError? })  // SSE, reanuda solo con Last-Event-ID
```
NestJS: `OvenbirdModule.forRoot({ baseUrl, clientId, clientSecret })` (o `forRootAsync`) desde `@ovenbird/node/nest`, que registra `OvenbirdService`.

**Errores del SDK:** `OvenbirdAuthError` (401), `OvenbirdNotFoundError` (404), `OvenbirdValidationError` (422), `OvenbirdRateLimitError` (429, con `retryAfterMs`), `OvenbirdError` (resto; tiene `status`, `code`, `message`, `details`).

### 2.2 Forma real de los datos
`Device` (de `devices.list`):
```json
{ "deviceId": "0523e8a8-...", "productId": "ob.lora.unit", "uid": "virtual-0523e8a8",
  "name": "Michi de prueba", "online": true, "lastSeenAt": "2026-11-23T18:55:39.606Z",
  "createdAt": "2026-11-23T18:55:39.606Z", "metadata": { "virtual": true }, "connection": "virtual" }
```
`location` dentro de `devices.status(...).dps`:
```json
{ "value": { "fix": "3d", "lat": -38.0055, "lon": -57.5426, "hdop": 1.2 }, "ts": "2026-11-23T18:55:39.606Z" }
```
Cada elemento de `devices.history(id, { dp: 'location' })`: `{ "ts": "...", "value": { fix, lat, lon, hdop } }`.

- `hdop` llega como decimal (1.2) y puede faltar. `fix` es `"none" | "2d" | "3d"` y puede faltar.
- DPs de `ob.lora.unit`: `location`, `battery_pct`, `link_rssi_dbm`, `link_snr_db`, `collar_online`, `fw_version`.

### 2.3 Cuidados con `devices.history`
- **No usar `everyS`** para la calidad de GPS: saltea puntos y puede esconder un salto.
- `limit` acepta **1..200** (verificado: más que eso → `422 validation_error`, también en `devices.list`).
- `limit` corta la respuesta y **no hay cursor**. Pedir los rangos por partes (un día por pedido), de a un pedido por vez. Si un pedido devuelve exactamente `limit` puntos, pedir otra vez **desde el `ts` del último punto devuelto** (`from` incluye la punta: ese punto se repite y se descarta por `ts`). Si los `limit` puntos tienen todos el mismo `ts`, seguir 1 ms después, para no quedar en un bucle. (Hasta el 27/11 se partía la parte en dos, que hace unas dos veces más pedidos.)
- No se sabe cuánto tiempo guarda Ovenbird el historial (pendiente de verificar con datos reales).
- Cuando corta en `limit`, devuelve los puntos **más viejos** del rango, en orden ascendente; `from` y `to` incluyen las puntas; sin `from` ni `to`, los más viejos de todo el historial (verificado el 27/11, ver la decisión de B8). Por eso funciona seguir desde el `ts` del último punto devuelto (punto anterior).

---

## 3. Variables de entorno

`backend/.env.example`
```
PORT=3001
DATABASE_URL=postgresql://USUARIO:CLAVE@localhost:5432/tp_mascotas
JWT_SECRET=
JWT_EXPIRES_IN_S=3600
OVENBIRD_URL=https://iotplatform.ovenbirdconsulting.com.ar
OVENBIRD_CLIENT_ID=
OVENBIRD_CLIENT_SECRET=
GPS_MAX_HDOP=5
GPS_MAX_SPEED_KMH=60
```

`frontend/.env.example`
```
NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
NEXT_PUBLIC_OVENBIRD_URL=https://iotplatform.ovenbirdconsulting.com.ar
NEXT_PUBLIC_USE_MOCKS=false
```

Raíz `.env.example` (Docker Compose)
```
POSTGRES_USER=
POSTGRES_PASSWORD=
POSTGRES_DB=tp_mascotas
```

---

## 4. Modelo de datos (Prisma)

```prisma
model User {
  id           String        @id @default(cuid())
  email        String        @unique
  passwordHash String
  name         String
  phone        String?
  createdAt    DateTime      @default(now())
  pets         Pet[]
  pairingCodes PairingCode[]
}

model Pet {
  id        String       @id @default(cuid())
  ownerId   String
  owner     User         @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  name      String
  species   String       // "dog" | "cat" | "other" (se acepta cualquier string, ver B3)
  breed     String?
  birthDate String?      // ISO 8601 o YYYY-MM-DD, tal como llega
  photoUrl  String?
  deviceId  String?      @unique   // ID del dispositivo en Ovenbird; único: un collar, una mascota
  createdAt DateTime     @default(now())
  updatedAt DateTime     @updatedAt
  gpsSettings GpsSettings?
  @@index([ownerId])
}

model PairingCode {
  id        String   @id @default(cuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  code      String
  createdAt DateTime @default(now())
  expiresAt DateTime
  @@index([userId, expiresAt])
}

model GpsSettings {            // solo si se hace el paso B9 (opcional)
  petId       String   @id
  pet         Pet      @relation(fields: [petId], references: [id], onDelete: Cascade)
  maxHdop     Float
  maxSpeedKmh Float
  updatedAt   DateTime @updatedAt
}
```

`/gps-track` usa la **opción A** (`devices.history`), así que no hay tabla de lecturas.

---

## 5. Orden y trabajo en paralelo

```
Paso 0 (todos)
   ├─► B1 ─► B2 ─► B3 ─────────────┐                       (P1)
   │     └─► B7 (clasificador)     │                       (P2)
   │     └─► B4 ───────────────────┴─► B5 ─► B6 ─► B8 ─► B9 (P2)
   └─► F1 ─► F2 ─► F3 ─► F4 ─► F5 ─► F6                    (P3, con datos de prueba hasta que esté el backend)
                                         └─► I1 ─► I2      (todos)
```

---

## 6. Pasos

### Paso 0 · Repositorio y estructura · Todos · ✅
- **Depende de:** nada.
- **Leer antes:** este plan (secciones 1 y 3).
- **Hacer:**
  - Estructura: `backend/`, `frontend/`, `firmware/` (vacía con `.gitkeep`, es del otro subgrupo), `docs/`.
  - Copiar a `docs/` los documentos `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md` y `API_Calidad_GPS.md`.
  - `.gitignore` raíz: `node_modules/`, `.env`, `.env.local`, `.env.*.local`, `dist/`, `.next/`, `coverage/`, `*.log`.
  - `docker-compose.yml` con PostgreSQL 16, puerto `5432`, volumen persistente, credenciales tomadas del `.env` raíz. `.env.example` raíz (sección 3).
  - `CLAUDE.md` con el contenido de la sección 1 de este plan y la indicación "leer `PLAN.md` antes de cada tarea".
  - `README.md` con las secciones que pide la consigna, vacías: descripción de la variante, arquitectura (diagrama), cómo ejecutar cada componente, variables de entorno, decisiones de diseño, justificación de los requisitos no funcionales.
  - `git init`, rama `main`, primer commit.
- **Listo cuando:** `docker compose up -d` levanta Postgres y `git status` no muestra ningún `.env`.

---

### Backend

### B1 · Esqueleto NestJS · P1 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** Paso 0.
- **Leer antes:** sección 1.3, `docs/ESPECIFICACION...` §5 y §6 (modelo `Problem`).
- **Hacer:**
  - Proyecto NestJS en `backend/`. `main.ts`: prefijo global `api/v1`, `enableCors()`, `ValidationPipe` del acuerdo, Swagger en `/api/docs` y JSON en `/api/docs-json` con esquema Bearer.
  - `ConfigModule` global que **valida** las variables de entorno al arrancar (falta una → no arranca, con mensaje claro). `backend/.env.example` (sección 3).
  - `PrismaModule` + `schema.prisma` completo (sección 4) + primera migración.
  - `common/`:
    - Filtro global de excepciones → RFC 9457 (`application/problem+json`). Los errores de `ValidationPipe` salen como `400 VALIDATION_ERROR` con `errors: [{ field, message }]`. Los errores inesperados salen como `500 INTERNAL_ERROR` sin detalles internos (el detalle va solo al log).
    - Clase `AppProblem(status, code, title, detail)` para lanzar errores propios.
    - Helper de paginación: DTO `PaginationQueryDto` (`page` ≥ 1, `limit` 1..100, defaults 1 y 20) y función que arma `{ data, meta }`.
  - Módulo `capabilities`: `GET /api/v1/capabilities` público → `{ apiVersion: "1", variants: ["gps-quality"] }`.
  - Scripts `start:dev`, `test`, `prisma:migrate`.
- **Listo cuando:** `npm run start:dev` arranca, `/api/docs` se ve, `/api/v1/capabilities` responde, y una ruta inexistente devuelve un 404 en formato RFC 9457. Prueba Jest del filtro de errores.

### B2 · Autenticación · P1 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B1.
- **Leer antes:** `docs/ESPECIFICACION...` §6 (`AuthToken`, `User`) y §7 (rutas Auth).
- **Hacer:**
  - `POST /auth/register` `{ email, password (≥8), name, phone? }` → `201 AuthToken`. Email repetido → `409 EMAIL_ALREADY_EXISTS`.
  - `POST /auth/login` `{ email, password }` → `200 AuthToken`. Credenciales malas → `401 INVALID_CREDENTIALS` (mismo error si el email no existe).
  - `GET /auth/me` → `200 User` (`{ id, email, name, phone }`, nunca `passwordHash`).
  - `AuthToken`: `{ accessToken, tokenType: "Bearer", expiresIn }`.
  - Guard JWT **global**; decorador `@Public()` para las rutas abiertas (`register`, `login`, `capabilities`). Token inválido o ausente → `401 UNAUTHORIZED`.
  - Decorador `@CurrentUser()` que entrega el `userId`.
  - Email normalizado (minúsculas, sin espacios).
- **Listo cuando:** pruebas Jest del `AuthService` (registro, email repetido, login correcto, login incorrecto) y las 3 rutas funcionan desde Swagger.

### B3 · Mascotas (CRUD) · P1 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B2.
- **Leer antes:** `docs/ESPECIFICACION...` §6 (`Pet`) y §7 (rutas Mascotas y reglas 1 y 2).
- **Hacer:**
  - `GET /pets` (paginado), `POST /pets`, `GET /pets/{petId}`, `PATCH /pets/{petId}`, `DELETE /pets/{petId}` → `204`.
  - `species`: validar que sea string, **sin rechazar** valores fuera de `dog|cat|other` (el acuerdo pide tolerancia).
  - Respuesta `Pet`: `{ id, name, species, breed, birthDate, photoUrl, deviceId, createdAt, updatedAt }`.
  - Helper reutilizable `findOwnedPetOrThrow(userId, petId)` en `pets.service` → `404 PET_NOT_FOUND` si no existe **o** es de otro usuario. Lo usan B5, B6 y B8.
  - Al borrar una mascota con collar, el vínculo desaparece con ella (el `deviceId` vive en `Pet`).
- **Listo cuando:** pruebas Jest del `PetsService` (crear, listar paginado, aislamiento entre usuarios, editar, borrar).

### B4 · Integración con Ovenbird · P2 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B1.
- **Leer antes:** sección 2 de este plan, `docs/ESPECIFICACION...` §7 regla 6.
- **Hacer:**
  - Instalar `@ovenbird/node` (sección 1.6). `OvenbirdModule.forRootAsync` con `ConfigService`.
  - Módulo propio `ovenbird` con un servicio **adaptador** (`OvenbirdGateway`) que es el único lugar del backend que importa el SDK. Métodos: `listAllDevices()` (recorre `nextCursor`), `getStatus(deviceId)`, `getLocationHistory(deviceId, from, to)` (aplica la sección 2.3), `createPairingCode(label?)`, `createEmbedToken(deviceIds, ttlS?)`.
  - Traducción de errores del SDK → RFC 9457: NotFound → `404 DEVICE_NOT_FOUND`; Validation → `422 OVENBIRD_VALIDATION`; RateLimit → `429 RATE_LIMITED`; Auth, red o 5xx → `502 OVENBIRD_UNAVAILABLE`. Sin filtrar mensajes internos ni secretos.
  - Mock del gateway para las pruebas (`test/ovenbird.mock.ts`) reutilizable por B5, B6 y B8.
- **Listo cuando:** pruebas Jest de la traducción de errores y de la paginación de `listAllDevices`.

### B5 · Dispositivos y vínculo · P2 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B3 y B4.
- **Leer antes:** `docs/ESPECIFICACION...` §6 (`Device`) y §7 (rutas Dispositivos, reglas 3 y 4).
- **Hacer:**
  - `POST /pairing-codes` `{ label? }` → `201 { code, expiresAt }`. Guarda el código en `PairingCode` con el `userId`.
  - `GET /devices` (paginado) → `Device[]` con `{ deviceId, name, productId, online, lastSeenAt, petId }`. Devuelve solo:
    1. Los dispositivos vinculados a mascotas del usuario.
    2. Los dispositivos **sin vincular** cuyo `createdAt` cae dentro de la vigencia (10 min) de algún código generado por ese usuario.
  - `PUT /pets/{petId}/device` `{ deviceId }` → `200 Pet`. El dispositivo tiene que existir en Ovenbird y estar entre los que el usuario puede ver según la regla 3, salvo los de `metadata.virtual = true` (si no, `404 DEVICE_NOT_FOUND`). Vinculado a otra mascota → `409 DEVICE_ALREADY_LINKED`. La mascota ya tiene otro → `409 PET_ALREADY_HAS_DEVICE`. Mismo `deviceId` → `200` (idempotente).
  - `DELETE /pets/{petId}/device` → `204`. Mascota sin collar → `404 DEVICE_NOT_LINKED`.
- **Listo cuando:** pruebas Jest del `DevicesService` con el mock (filtro de `/devices`, los tres casos del `PUT`, desvincular) y prueba manual con el dispositivo virtual.

### B6 · Token del mapa · P2 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B5.
- **Leer antes:** `docs/ESPECIFICACION...` §7 (ruta Mapa, regla 5).
- **Hacer:**
  - `POST /embed-token` `{ deviceIds?, petId?, ttlS? }` → `200 { token, expiresAt }`.
  - Sin `deviceIds` ni `petId`: todos los `deviceId` vinculados del usuario (máximo 50). Ninguno → `409 NO_LINKED_DEVICES`.
  - Con `petId`: el de esa mascota (`findOwnedPetOrThrow`; sin collar → `409 NO_LINKED_DEVICES`).
  - Con `deviceIds`: todos tienen que estar vinculados a mascotas del usuario; si no → `403 DEVICE_NOT_OWNED`.
  - `ttlS` se limita a 1..3600 (default 900).
- **Listo cuando:** pruebas Jest de los cuatro casos. Nunca aparece `clientSecret` en la respuesta.

### B7 · Clasificador de calidad (función pura) · P2 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** B1 (solo necesita el proyecto y Jest).
- **Leer antes:** `docs/API_Calidad_GPS.md` §8.
- **Hacer:** en `backend/src/gps-quality/classifier.ts`, funciones **sin dependencias de NestJS ni del SDK**:
  - `accuracyMeters(hdop)` → `hdop × 2.5` redondeado a 1 decimal, o `null`.
  - `accuracyLevel({ fix, hdop })` → `HIGH | MEDIUM | LOW | UNKNOWN | NONE` (con fix `2d` baja un nivel).
  - `classifyTrack(points, settings)` → recibe puntos ordenados por `ts` y devuelve cada uno con `accuracy`, `accuracyM`, `filtered`, `reason`. Reglas en orden: `NO_FIX` → `LOW_QUALITY` (no se aplica si `hdop` es `null`) → `JUMP` (velocidad Haversine contra el **último punto válido**; no se aplica si pasaron más de 10 min).
  - `settings` por defecto desde `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH`.
- **Listo cuando:** pruebas Jest con al menos estos casos: sin fix, lat/lon fuera de rango, HDOP alto, HDOP `null`, fix 2D, un salto aislado (el punto siguiente correcto **no** se marca), salto después de más de 10 min (no se marca), lista vacía.

### B8 · Endpoints de la variante · P2 · ✅
- **Responsable:** Laura Tolaba
- **Nota:** hecho y probado con el mock. **Falta la prueba manual** con historial real (ver "Pendientes externos").
- **Depende de:** B5 y B7.
- **Leer antes:** `docs/API_Calidad_GPS.md` §5.1, §5.2 y §6.
- **Hacer:**
  - `GET /pets/{petId}/gps-quality`: última `location` de `getStatus`; `lastFixAt` = `ts` de ese DP; `filteredCount` = descartados del historial desde el inicio del día en hora argentina (`filteredSince`, expresado en UTC). Casos especiales del §5.1.
  - `GET /pets/{petId}/gps-track?from&to&includeFiltered`: defaults (últimas 24 h), validación (`to > from`, rango ≤ 7 días → `400 VALIDATION_ERROR`), historial por partes (sección 2.3), `classifyTrack`, resumen (`summary`). Con `includeFiltered=false` solo devuelve los válidos, pero el resumen cuenta todos.
  - En /gps-track, los puntos sin lat/lon (decisión 4 del B7) no se incluyen en points, ni siquiera con includeFiltered=true, pero sí se cuentan en summary.totalPoints y en filteredByReason.NO_FIX.
  - Ambas: `findOwnedPetOrThrow`; mascota sin collar → `409 PET_HAS_NO_DEVICE`.
  - Swagger: tag `gps-quality` y extensión `x-variant: gps-quality` en cada ruta.
- **Listo cuando:** pruebas Jest del servicio con el mock (respuesta normal, sin lecturas, sin fix, sin HDOP, rango inválido) y prueba manual con el dispositivo virtual.

### B9 · Umbrales configurables (opcional) · P2 · ✅
- **Responsable:** Laura Tolaba
- **Nota:** también se hizo el formulario de umbrales del frontend, que F6 había dejado para cuando existiera B9 (en la pantalla "Recorrido", con sus datos de prueba).
- **Depende de:** B8.
- **Leer antes:** `docs/API_Calidad_GPS.md` §5.3.
- **Hacer:** `GET` y `PUT /pets/{petId}/gps-settings` (`maxHdop` 1–20, `maxSpeedKmh` 5–150). Sin fila → devuelve los valores del `.env`. B8 usa los umbrales de la mascota si existen.
- **Listo cuando:** pruebas Jest de lectura, actualización y validación de rangos.

---

### Frontend

> Hasta que el backend esté listo, el frontend usa **datos de prueba** con la forma exacta de los ejemplos de `docs/ESPECIFICACION...` y `docs/API_Calidad_GPS.md`.

### F1 · Esqueleto Next.js · P3 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** Paso 0.
- **Leer antes:** sección 1 y 3 de este plan, `docs/ESPECIFICACION...` §5.
- **Hacer:**
  - Proyecto Next.js (App Router, TypeScript) en `frontend/`. `frontend/.env.example` (sección 3).
  - Instalar `@ovenbird/react` (sección 1.6) y agregarlo a `transpilePackages`.
  - `lib/api.ts`: cliente único que usa `NEXT_PUBLIC_API_URL`, agrega el `Bearer`, interpreta los errores RFC 9457 (`title`, `detail`, `code`, `errors`) y ante un `401` cierra la sesión.
  - Interruptor de datos de prueba (`NEXT_PUBLIC_USE_MOCKS=true`) para trabajar sin backend.
  - Layout base usable en celular y escritorio, con componentes de carga y de error reutilizables.
- **Listo cuando:** `npm run dev` arranca y el cliente maneja un error de prueba mostrando el `title` y el `detail`.

### F2 · Autenticación y capacidades · P3 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** F1 (y B2 para probar de verdad).
- **Leer antes:** `docs/ESPECIFICACION...` §7 (Auth) y Parte III ("Todo Frontend").
- **Hacer:**
  - Pantallas de login y registro con validación y mensajes de error. Registro: aceptar `EMAIL_ALREADY_EXISTS` **y** `EMAIL_TAKEN`.
  - Contexto de sesión (token + usuario de `/auth/me`) y rutas protegidas (sin sesión → login).
  - Al iniciar sesión, pedir `GET /capabilities` y guardar `variants`. Si responde `404`, usar `variants = []`. Hook `useHasVariant('gps-quality')`.
- **Listo cuando:** se puede registrar, entrar, ver "Mis mascotas" vacío y salir.

### F3 · Mascotas · P3 · ✅
- **Responsable:** Joaquin Ferri
- **Depende de:** F2 (y B3).
- **Leer antes:** `docs/ESPECIFICACION...` §6 (`Pet`) y §7 (Mascotas).
- **Hacer:** listado paginado, alta, edición y baja (con confirmación propia, no `window.confirm`). Estados de carga, vacío y error.
- **Listo cuando:** CRUD completo funcionando contra el backend o los datos de prueba.

### F4 · Emparejar y vincular collar · P3 · ✅
- **Responsable:** Laura Tolaba
- **Depende de:** F3 (y B5).
- **Leer antes:** `docs/ESPECIFICACION...` §7 (Dispositivos).
- **Hacer:**
  - Botón "Emparejar collar": llama a `POST /pairing-codes` y muestra el código, la cuenta regresiva hasta `expiresAt` y las instrucciones para ingresarlo en la app Ovenbird Smart.
  - Lista de `GET /devices` con un botón para vincular a la mascota (`PUT /pets/{petId}/device`) y otro para desvincular. Mensajes claros para cada `409`.
- **Listo cuando:** con la app en el celular, el collar aparece en la lista y queda vinculado.

### F5 · Mapa en vivo y estado · P3 · ✅
- **Responsable:** Laura Tolaba
- **Depende de:** F4 (y B6).
- **Leer antes:** sección 2 de este plan, consigna §7.
- **Hacer:**
  - `OvenbirdProvider` con `baseUrl = NEXT_PUBLIC_OVENBIRD_URL` y `getToken` → `POST /embed-token` del backend.
  - `DeviceMap` con las mascotas vinculadas; al elegir una, el mapa la centra.
  - Ficha de estado con `useDeviceStatus`: `OnlineBadge`, `BatteryIndicator` y última vez visto.
  - **Averiguar** si `DeviceMap` permite dibujar encima (un círculo o una línea). Anotar el resultado en "Decisiones tomadas", porque define F6.
- **Listo cuando:** la mascota con el dispositivo virtual se ve en el mapa con su estado.

### F6 · Pantallas de calidad de GPS · P3 · ✅
- **Responsable:** Laura Tolaba
- **Nota:** hecho y probado con los datos de prueba y un backend simulado. **Falta la prueba manual** con historial real y en un navegador de verdad (ver "Pendientes externos").
- **Depende de:** F5 (y B8).
- **Leer antes:** `docs/API_Calidad_GPS.md` §5 y §10.
- **Hacer** (todo visible **solo** si `useHasVariant('gps-quality')`):
  - Indicador de precisión junto al mapa: color por `accuracy`, texto "±X m · hace N min", descartados del día. Refresco cada 30 s. `UNKNOWN` y `NONE` con su propio texto.
  - Círculo de radio `accuracyM` sobre el punto, si F5 confirmó que se puede; si no, solo el indicador.
  - Pantalla "Recorrido": elegir rango, dibujar la línea con los puntos válidos e interruptor "mostrar descartados" (en gris, con el motivo). Si `DeviceMap` no dibuja líneas, usar un mapa propio (por ejemplo, `react-leaflet`) **solo con datos de nuestro backend**.
  - Formulario de umbrales si existe B9.
- **Listo cuando:** con el backend de otro grupo (sin `gps-quality`) estas pantallas no aparecen y nada se rompe.

---

### Integración y cierre

### I1 · Pruebas de punta a punta · Todos · ⬜
- **Depende de:** B8 y F6.
- **Hacer:**
  - Recorrido completo: registro → mascota → código → app → vincular → mapa → calidad → recorrido.
  - Con lecturas malas: simulador de la cátedra (`lora-unit --chaos`) o la unidad real del otro subgrupo.
  - Prueba cruzada: nuestro frontend contra el backend de otro grupo (cambiando solo `NEXT_PUBLIC_API_URL`) y al revés. Cargar en Ovenbird los orígenes necesarios (máximo 10 por proyecto).
- **Listo cuando:** todo funciona y los problemas encontrados quedan anotados.

### I2 · README y despliegue · Todos · ⬜
- **Depende de:** I1.
- **Hacer:** completar las secciones del README (cómo correr backend, frontend y base; variables; decisiones; justificación de cada requisito no funcional). Desplegar el frontend (y el backend si se puede) y cargar esas URLs como orígenes en Ovenbird.
- **Listo cuando:** alguien que no es del grupo puede levantar todo siguiendo el README.

---

## 7. Pendientes externos

| Pendiente | Con quién | Afecta a |
|---|---|---|
| ¿La unidad completa `LOCATION.ts` con el TLV `0x22` (hora del fix)? | Subgrupo firmware | B8 (`lastFixAt`) |
| Dónde se descarga el simulador `lora-unit --chaos` | Docente | I1 |
| Cuánto tiempo guarda Ovenbird el historial | Probar con datos reales | B8 (rango máximo) |
| La `location` del collar de prueba (app Ovenbird Smart en modo simulado) llega con un `ts` fijo del **10/11/2024**, y su historial está vacío en cualquier rango (ver el detalle abajo). ¿Pasa también con la unidad real? ¿Por qué Ovenbird no guarda esos puntos en el historial? | Subgrupo firmware y docente | B8 (`lastFixAt`, `/gps-track`, `filteredCount`), F5, I1 |
| **Prueba manual de B8 y F6** con historial de `location` real: `/gps-quality` (`filteredCount`, `lastFixAt`) y `/gps-track` (puntos, descartes, rango largo). Ni el collar simulado de la app ni el dispositivo virtual generan historial. Aprovechar para medir cuánto tarda de verdad un `/gps-track` de 24 h y de 7 días (qué puntos devuelve Ovenbird cuando corta ya está verificado: ver la decisión de B8). En F6, mirar en Chrome (celular y escritorio) el indicador y el círculo en `/mapa` (que el refresco de 30 s no rearme el mapa) y el recorrido en `/mascotas/{id}/recorrido` (la línea, los descartados en gris con su motivo, la espera de un rango largo y "Cancelar"). | Subgrupo firmware (unidad real) o docente (simulador `lora-unit`) | B8, F6, I1 |

**Detalle de la `location` vieja (consultado con `@ovenbird/node` el 27/11 a las 03:04 UTC).** Collar `265fe15e-ccd0-47d7-a245-262a35376f72` (`OB-EE10`, `ob.lora.unit`, `connection: ble-bridge`, creado el 27/11 a las 02:55:44 UTC, vinculado a Patroclo), emparejado con la app en modo simulado:
- **Estado:** `online: true` y `lastSeenAt` = la hora actual (03:04:18Z). `battery_pct`, `collar_online`, `link_rssi_dbm` y `link_snr_db` llegan con `ts` actual y se renuevan cada ~4–6 s. En cambio, `location` tiene `ts = 2024-11-10T05:20:00.000Z` y siempre el mismo valor (`{ fix: "3d", lat: -38.0055, lon: -57.5426, hdop: 0.9 }`, igual en tres lecturas separadas por 6 s). `fw_version` tiene ese mismo `ts` de 2024. Parece la hora que manda el dispositivo simulado (`LOCATION.ts`), no la de la plataforma; no se pudo confirmar.
- **Historial de `location`:** 0 puntos en las últimas 24 h, en cada uno de los 7 días anteriores (de a un día, `limit` 200, sin `everyS`), sin `from`/`to`, en 2024-11-10 05:00–06:00, del 09/11 al 11/11/2024 y desde el 01/01/2024 hasta hoy. `fw_version` tampoco tiene historial. En cambio, `battery_pct` y `collar_online` tienen 129 puntos cada uno entre las 02:55:48Z y las 03:04:17Z. No se sabe si la app manda `location` una sola vez o la repite con el mismo `ts`, ni por qué esos puntos no quedan en el historial (¿descarta un `ts` fuera del período que guarda, o uno repetido?).
- **Efecto en B8:** (1) `lastFixAt` = `ts` del DP: daría el 10/11/2024, y el frontend diría que la posición tiene dos años, aunque la unidad esté reportando ahora. La regla del §5.1 ("si llegó en `0`, se usa la hora de la plataforma") no cubre una hora **vieja pero distinta de 0**. Hay que decidir en B8 si se desconfía de un `ts` muy anterior a `lastSeenAt` o en el futuro. (2) `/gps-track` con el rango por defecto (últimas 24 h) devolvería `points: []` y `summary.totalPoints: 0`, y `filteredCount` de `/gps-quality` sería `0`, aunque el collar esté en línea. Con este collar no se puede probar B8: hace falta la unidad real o el simulador `lora-unit --chaos`. Si la unidad real también manda una hora de fix fija o con el reloj mal, el historial (que se pide por fechas) no la encontraría. Esto se cruza con el pendiente del TLV `0x22`.
- **Efecto en F5:** la ficha muestra "Visto hace un momento" (`lastSeenAt` de la unidad) y "⚠ Última posición el 10/11/2024" (`ts` de `location`). Es lo que dicen los datos y el aviso funciona como se pidió. Pero si la causa es una hora de fix falsa, el aviso va a estar siempre encendido con este collar.

## 8. Decisiones tomadas

- `/gps-track` usa la opción A (`devices.history`), sin tabla de lecturas propia. (23/11)
- Base de datos: PostgreSQL con Prisma, levantada con Docker Compose. (23/11)
- Autenticación: JWT propio emitido por el backend. (23/11)
- Email repetido en el registro: nuestro backend responde `EMAIL_ALREADY_EXISTS`; nuestro frontend acepta también `EMAIL_TAKEN`. (23/11)
- Paso 0: el repo ya existía (GitHub, rama `main`), así que no se hizo `git init`; los documentos se movieron a `docs/` con `git mv`. `Cuenta.txt` (credenciales personales) quedó en `.gitignore`. `backend/` y `frontend/` llevan `.gitkeep` hasta B1/F1. (23/11)
- Paso 0 verificado: `docker compose up -d` levanta el contenedor `tp_mascotas_db` (postgres:16, puerto 5432, volumen `pgdata`) en estado `healthy`, y `git status` no muestra ningún `.env`. (23/11)
- B1: **NestJS 10** (no 11/12) porque `@ovenbird/node` 1.0.0 declara `peerDependencies: @nestjs/common ^10`; además Nest 12 es solo ESM y su plantilla trae Vitest. Con Nest 10 quedan CommonJS + Jest como pide el plan. (23/11)
- B1: **Prisma 6** (6.19.3), no 7/8: Prisma 7 cambia a adaptadores y cliente ESM, y `latest` hoy es una RC de la 8. (23/11)
- B1: **no trabajar el repo dentro de Google Drive.** `npm install` falla ahí (`TAR_ENTRY_ERROR EBADF`) y `node_modules` se sincronizaría. Clonar en un disco local (por ejemplo `C:\Facultad\TP-final-SD`). (23/11)
- B1: errores RFC 9457 → `type` = `https://api.grupo2.example/problems/<code-en-kebab>` (como el ejemplo de `docs/API_Calidad_GPS.md` §3.1). `title` en castellano. Las `HttpException` 4xx de Nest salen con `code` = nombre del estado (`NOT_FOUND`, `UNAUTHORIZED`, ...). JSON mal formado → `400 INVALID_JSON`. Cualquier error no previsto (incluidas `HttpException` 5xx que no sean `AppProblem`) → `500 INTERNAL_ERROR`, con el detalle solo en el log. (23/11)
- B1: `AppProblem(status, code, title, detail, errors?)` vive en `src/common/errors/app-problem.ts`; la paginación (`PaginationQueryDto`, `toSkipTake`, `paginate`) en `src/common/pagination/pagination.ts`. La configuración HTTP común (prefijo, CORS, `ValidationPipe`, filtro) está en `configureApp()` de `src/app.setup.ts`, que usan `main.ts` y las pruebas. (23/11)
- B1: variables de entorno validadas con `class-validator` (`src/config/env.validation.ts`). Obligatorias: `DATABASE_URL`, `JWT_SECRET`, `OVENBIRD_CLIENT_ID`, `OVENBIRD_CLIENT_SECRET` (vacía = faltante). Las que tienen valor en `.env.example` (`PORT`, `JWT_EXPIRES_IN_S`, `OVENBIRD_URL`, `GPS_MAX_HDOP`, `GPS_MAX_SPEED_KMH`) toman ese valor por defecto. Hasta B4 se pueden poner valores provisorios en las de Ovenbird. (23/11)
- B1: `capabilities` es pública porque todavía no hay guard global; cuando B2 agregue el guard JWT, hay que ponerle `@Public()`. (23/11)
- B1: las pruebas Jest buscan `*.spec.ts` en `src/` y `test/`; no hay `test:e2e` aparte. `test/http.spec.ts` levanta la app sin base de datos para probar capabilities, 404, 400 y JSON inválido. (23/11)
- B2: `@nestjs/jwt` 10 y `@nestjs/passport` 10 (por Nest 10), `passport-jwt` y `bcrypt` 6 (trae binarios precompilados, en Windows no hace falta compilar). Costo de bcrypt: 10. (23/11)
- B2: el JWT lleva solo `{ sub: userId }` (más `iat`/`exp`), firmado con HS256 y `JWT_SECRET`. No hay `refreshToken` (es opcional en el acuerdo). `AuthToken` = `{ accessToken, tokenType: "Bearer", expiresIn }`. (23/11)
- B2: `JWT_EXPIRES_IN_S` se lee siempre con `jwtExpiresInS()` (`src/auth/auth.config.ts`), que lo convierte a número: Prisma carga el `.env` en `process.env` y `ConfigService` puede devolver `"3600"` como texto, que `jsonwebtoken` tomaría como **milisegundos**. (23/11)
- B2: guard JWT global (`APP_GUARD` en `AuthModule`). `@Public()` (`src/auth/public.decorator.ts`) en `register`, `login` y `capabilities`. `@CurrentUser()` (`src/auth/current-user.decorator.ts`) devuelve el `userId` como `string`. Token ausente, inválido, vencido o de otra clave → `401 UNAUTHORIZED`. (23/11)
- B2: validación del registro: `password` 8..72 caracteres (bcrypt ignora lo que pasa de 72 bytes), `name` obligatorio (se recorta, máx. 100), `phone` opcional (máx. 30), `email` máx. 254. El email se normaliza (minúsculas y sin espacios) en el DTO y otra vez en `UsersService`. (23/11)
- B2: login con email inexistente compara igual contra un hash de relleno, para que la respuesta tarde lo mismo y no revele qué emails existen. Si dos registros simultáneos chocan en el índice único (`P2002`), también sale `409 EMAIL_ALREADY_EXISTS`. `GET /auth/me` con el token de un usuario que ya no existe → `401 UNAUTHORIZED`. (23/11)
- B2: módulo `users` con `UsersService` (`findByEmail`, `findById`, `create`, `toDto`): es el único que toca `passwordHash`; `UserDto` nunca lo incluye. No expone rutas propias (no hay rutas de usuarios en el acuerdo). (23/11)
- B2: pruebas en `src/auth/auth.service.spec.ts` (servicio) y `test/auth.http.spec.ts` (HTTP + guard), con una tabla `User` en memoria (`test/fakes/in-memory-users.prisma.ts`), sin base de datos. Prueba manual contra Postgres: las 3 rutas responden como se espera y aparecen en Swagger (`/auth/me` con candado Bearer). (23/11)
- B3: módulo `pets` (`PetsService` exportado). `findOwnedPetOrThrow(userId, petId)` vive en `src/pets/pets.service.ts` (como pide el paso) y es **la** verificación de dueño: no existe o es de otro usuario → `404 PET_NOT_FOUND`. `update` y `remove` filtran por `{ id, ownerId }` en la misma consulta (`updateMany`/`deleteMany`), así que tampoco revelan mascotas ajenas. (24/11)
- B3: `deviceId` **no** se recibe en `POST` ni en `PATCH /pets` (el `ValidationPipe` lo descarta en silencio); solo se cambia con `PUT/DELETE /pets/{petId}/device` (B5). La respuesta `Pet` nunca incluye `ownerId`. (24/11)
- B3: validación: `name` (1..100) y `species` (1..50) obligatorios al crear, se recortan; `species` acepta cualquier texto, guardado tal como llega (sin pasar a minúsculas). `breed` (máx. 100), `birthDate` (máx. 40, sin validar el formato: se guarda tal como llega) y `photoUrl` (máx. 2048, sin exigir URL) son opcionales; `""` se guarda como `null`. En `PATCH`, `null` borra los opcionales, pero `name`/`species` en `null` o vacíos → `400 VALIDATION_ERROR`. (24/11)
- B3: `GET /pets` ordena por `createdAt` descendente (las más nuevas primero) con `id` como desempate, para que la paginación sea estable. (24/11)
- B3: transformaciones `trimString`/`trimOrNull` en `src/common/transforms.ts` (`auth.dto.ts` ahora usa `trimString` de ahí). `PageMetaDto` en `common/pagination` para documentar `meta` en Swagger. (24/11)
- B3: pruebas en `src/pets/pets.service.spec.ts` (servicio) y `test/pets.http.spec.ts` (HTTP), con una tabla `Pet` en memoria (`test/fakes/in-memory-pets.prisma.ts`). Prueba manual contra Postgres: crear, editar (cambia `updatedAt`), listar, borrar (`204`) y el `404` posterior en RFC 9457; las rutas aparecen en Swagger. (24/11)
- B4: `@ovenbird/node` instalado por URL. Como el proyecto usa `moduleResolution` node10 (no lee `exports`), `tsconfig.json` tiene un `paths` **solo para tipos**: `@ovenbird/node/nest` → `dist/nest.d.cts`. En ejecución Node y Jest resuelven `exports` bien. (24/11)
- B4: módulo `ovenbird` (`src/ovenbird/`): `OvenbirdModule` propio configura el del SDK con `forRootAsync` + `ConfigService` y exporta **solo** `OvenbirdGateway`. Los otros módulos importan `OvenbirdModule` e inyectan el gateway; los tipos (`OvenbirdDevice`, `OvenbirdDeviceStatus`, `HistoryPoint`) también se importan del gateway, nunca del SDK. (24/11)
- B4: los errores del SDK se reconocen por `name`, **no** con `instanceof`: `@ovenbird/node/nest` trae su propia copia de las clases de error (distinta de la que exporta `@ovenbird/node`). Traducción en `translateOvenbirdError` (`src/ovenbird/ovenbird.errors.ts`): NotFound → `404 DEVICE_NOT_FOUND`, Validation → `422 OVENBIRD_VALIDATION`, RateLimit → `429 RATE_LIMITED` (la espera va en el `detail`, sin cabecera `Retry-After`), todo lo demás (Auth 401/403, red, timeout, 5xx, otros) → `502 OVENBIRD_UNAVAILABLE`. El mensaje de Ovenbird nunca llega a la respuesta; al log va clase, estado, código y mensaje, sin `details`. (24/11)
- B4: el límite de Ovenbird es `limit` 1..200 (verificado con el dispositivo virtual). `listAllDevices` pide páginas de 200 y corta si un cursor se repite. `getLocationHistory` pide el DP `location` de a un día, con `limit` 200 y sin `everyS`; si una parte vuelve con 200 puntos la parte en dos (hasta 1 s; **cambiado en B8**: ahora sigue desde el `ts` del último punto, ver más abajo), descarta duplicados por `ts` y devuelve los puntos ordenados. `value` se devuelve sin validar (lo interpreta B7/B8). Las partes se piden de a una, no en paralelo, para no gatillar el rate limit. Timeout y reintentos: los del SDK (10 s, 2 reintentos). (24/11)
- B4: mock reutilizable en `test/ovenbird.mock.ts`: `createOvenbirdGatewayMock()`, `ovenbirdGatewayProvider(mock)`, `fakeDevice()`, `fakeStatus()`, `fakeLocationPoint()`, con la forma real de los datos (Plan §2.2). Pruebas: `src/ovenbird/ovenbird.errors.spec.ts` y `src/ovenbird/ovenbird.gateway.spec.ts`. Prueba manual con el dispositivo virtual (Nest DI real): lista, estado, historial, token de embebido y `404 DEVICE_NOT_FOUND` para un ID inexistente. (24/11)
- B5: módulo `devices` (`src/devices/`) con las 4 rutas (`POST /pairing-codes`, `GET /devices`, `PUT` y `DELETE /pets/{petId}/device`). Importa `PetsModule` (`findOwnedPetOrThrow`, `toPetDto`) y `OvenbirdModule` (gateway). Errores nuevos: `409 DEVICE_ALREADY_LINKED`, `409 PET_ALREADY_HAS_DEVICE`, `404 DEVICE_NOT_LINKED`. (24/11)
- B5: ventana de la regla 3 = `[expiresAt − 10 min, expiresAt]` del código, con el `expiresAt` que devuelve Ovenbird: las dos puntas usan el reloj de Ovenbird (el mismo del `createdAt` del dispositivo), así un desfase del reloj del servidor no afecta. Verificado: el código dura exactamente 10 min. Se consideran **todos** los códigos del usuario (no solo los vigentes), porque la regla mira cuándo apareció el dispositivo, no la hora actual: un collar emparejado y no vinculado sigue apareciendo aunque el código ya haya vencido. La consulta acota por `expiresAt` (usa el índice `[userId, expiresAt]`). (24/11)
- B5: si un collar libre cae en la ventana de códigos de dos usuarios, los dos lo ven; el primero que lo vincula se lo queda y el otro recibe `409 DEVICE_ALREADY_LINKED` (y deja de verlo). Los collares vinculados a mascotas de otros usuarios nunca aparecen. Una mascota cuyo `deviceId` ya no existe en Ovenbird no genera fila en `/devices` (no hay datos para mostrar). (24/11)
- B5: `GET /devices` trae todo `listAllDevices()` en cada pedido, filtra y pagina en memoria; siempre devuelve `meta`. Orden: `createdAt` de Ovenbird descendente, `deviceId` como desempate. (24/11)
- B5: `PUT /pets/{petId}/device`, orden de las verificaciones: mascota del usuario (`404 PET_NOT_FOUND`) → mismo `deviceId` → `200` **sin consultar Ovenbird** (idempotente aunque Ovenbird no responda) → otro collar en la mascota (`409 PET_ALREADY_HAS_DEVICE`) → collar en otra mascota de cualquier usuario (`409 DEVICE_ALREADY_LINKED`) → existe en Ovenbird y el usuario lo puede ver (ver la decisión siguiente; si no, `404 DEVICE_NOT_FOUND`). La escritura es `updateMany` con `deviceId: null` en el `where`; si dos pedidos chocan, el índice único (`P2002`) da `409 DEVICE_ALREADY_LINKED` y una mascota que recibió otro collar mientras tanto da `409 PET_ALREADY_HAS_DEVICE`. (24/11)
- B5 (endurecido): el `PUT` solo vincula collares que el usuario puede ver según la regla 3, es decir, los que **aparecieron durante uno de sus códigos** (misma ventana que `GET /devices`, misma función `pairedByUser`). Si no, `404 DEVICE_NOT_FOUND`, con el mismo cuerpo que un collar inexistente (`deviceNotFound()` en `ovenbird.errors.ts`), así no se revela que existe. Así nadie puede adueñarse de un collar ajeno solo por conocer su `deviceId`. **Excepción para pruebas:** los dispositivos con `metadata.virtual === true` (el dispositivo virtual de Ovenbird) se vinculan sin código. Para leer `createdAt` y `metadata` se agregó `OvenbirdGateway.getDevice()` (`ob.devices.get`; verificado con el dispositivo virtual: trae `metadata: { virtual: true }`). Un collar ya vinculado a otra mascota, aunque sea de otro usuario, sigue dando `409 DEVICE_ALREADY_LINKED` (lo pide la regla 4 del acuerdo, que manda sobre este plan). (24/11)
- B5: `deviceId` del `PUT` validado con `^[A-Za-z0-9_-]+$` (máx. 128): el SDK lo pega sin codificar en la URL de Ovenbird, así que un `../` podría apuntar a otra ruta de Ovenbird. `label` de `/pairing-codes` opcional, se recorta, máx. 100; vacío o `null` → no se manda. (24/11)
- B5: el chequeo de `P2002` pasó a `isUniqueViolation()` en `src/common/prisma-errors.ts` (lo usan `UsersService` y `DevicesService`). Fakes nuevos/ampliados: `test/fakes/in-memory-pairing-codes.prisma.ts` y `in-memory-pets.prisma.ts` (filtro por `deviceId` e índice único). Pruebas: `src/devices/devices.service.spec.ts` y `test/devices.http.spec.ts`. (24/11)
- B5: prueba manual contra Postgres y Ovenbird real con un usuario nuevo: `/devices` vacío → `PUT` con el `deviceId` del dispositivo virtual (`200`) → `/devices` lo muestra con el `petId` → `PUT` repetido `200` → `409 DEVICE_ALREADY_LINKED`, `409 PET_ALREADY_HAS_DEVICE`, `404 DEVICE_NOT_FOUND`, `400` con `../` → `POST /pairing-codes` `201` (vence a los 10 min) → `DELETE` `204` → `/devices` vacío → `DELETE` otra vez `404 DEVICE_NOT_LINKED`. Al final se borraron las mascotas de prueba, así que el dispositivo virtual quedó libre. (24/11)
- B6: `POST /embed-token` vive en el módulo `devices` (no hay módulo `map` en la lista de CLAUDE.md §1.5), en archivos propios: `embed-token.controller.ts` (tag Swagger `map`, responde `200`), `embed-token.service.ts` (`EmbedTokenService`) y `embed-token.dto.ts`. Errores nuevos: `409 NO_LINKED_DEVICES` y `403 DEVICE_NOT_OWNED` (el acuerdo lista `403` para esta ruta, así que acá no se aplica "ajeno → 404"; una mascota ajena en `petId` sí da `404 PET_NOT_FOUND`). (24/11)
- B6: sin `deviceIds` ni `petId` → los `deviceId` de las mascotas del usuario con collar, las **50 más nuevas** (`createdAt desc`) si hay más. `deviceIds: []` o `null` y `petId: null` cuentan como "no vino". Los `deviceIds` repetidos se unifican. Un `deviceId` que no está vinculado a ninguna mascota del usuario (libre, de otro usuario o inexistente) → `403 DEVICE_NOT_OWNED`, sin consultar Ovenbird. (24/11)
- B6: `petId` y `deviceIds` juntos (el acuerdo no lo define): se verifican los dos y el token cubre la unión. Si la unión pasa de 50 → `400 VALIDATION_ERROR` (`errors[0].field = "deviceIds"`). (24/11)
- B6: validación: `deviceIds` array de hasta 50, cada uno con el mismo patrón y largo que el `deviceId` del `PUT` (`DEVICE_ID_PATTERN`/`DEVICE_ID_MAX`, ahora exportados de `devices.dto.ts`); `petId` string no vacío; `ttlS` número finito. `ttlS` **no se rechaza** fuera de rango: se redondea y se limita a 1..3600 (`clampTtlS`), sin valor → 900. La respuesta se arma a mano (`{ token, expiresAt }` en ISO), así nunca sale otro campo. (24/11)
- B6: pruebas en `src/devices/embed-token.service.spec.ts` y `test/embed-token.http.spec.ts`; el fake de `Pet` acepta `deviceId: { not: null }`. Prueba manual contra Postgres y Ovenbird real con el dispositivo virtual: sin collares `409`, todos / `petId` con `ttlS: 60` (vence al minuto) / `deviceIds` → `200`, `deviceIds` de otro usuario `403 DEVICE_NOT_OWNED`, `petId` ajeno `404`, mascota sin collar `409`, `../` → `400`. Las mascotas de prueba se borraron (el dispositivo virtual quedó libre). (24/11)
- F1: **Next.js 14.2.35** (no 15/16): `@ovenbird/react` 1.0.0 declara `peerDependencies: react ^18`, y el App Router de Next 15/16 exige React 19. `npm audit` reporta vulnerabilidades de Next 14 que solo están corregidas en Next 16; la mayoría afecta funciones que no usamos (optimización de imágenes, Server Actions, middleware, rewrites). **Revisarlo en I2 antes de desplegar.** Proyecto creado con `create-next-app@14.2.35`: TypeScript, App Router, carpeta `src/`, alias `@/*`, ESLint, **sin Tailwind** (CSS propio en `globals.css`). `transpilePackages: ['@ovenbird/react']` en `next.config.mjs`; verificado con una página temporal que importaba el SDK (compiló y se borró). (25/11)
- F1: variables en `frontend/.env.local` (convención de Next; `.env.example` se copia ahí). Se agregó `NEXT_PUBLIC_USE_MOCKS` (default `false`) a `frontend/.env.example` y a la sección 3. Todas se leen en un solo lugar: `getConfig()` de `src/lib/config.ts` (quita la `/` final de las URLs; defaults iguales a `.env.example`). (25/11)
- F1: cliente único `src/lib/api.ts` (`api.get/post/put/patch/delete` y `apiRequest`). Las rutas se pasan sin `/api/v1` (`api.get('/pets', { query: { page: 1 } })`). `auth: false` no manda el token (registro, login, capabilities). `204` o cuerpo vacío → `undefined`. Cualquier falla sale como `ApiError` (`src/lib/problem.ts`) con `status`, `code`, `title`, `detail`, `errors` y `type`. Sin respuesta → `status 0`, `NETWORK_ERROR`. Si el cuerpo no es RFC 9457, se completa: `title` y `code` según el estado HTTP, y se entiende el formato por defecto de NestJS (`{ statusCode, message, error }`) por si otro grupo lo usa. Un pedido cancelado (`AbortError`) se relanza tal cual, sin convertirlo. (25/11)
- F1: el token vive en `src/lib/session.ts` (`getAccessToken`, `setAccessToken`, `clearSession`, `onSessionChange`), en `localStorage` (en memoria si no hay). Un `401` cierra la sesión **solo si el pedido llevaba token y ese token sigue siendo el actual**: un `401 INVALID_CREDENTIALS` del login no cierra nada. El cliente no redirige: avisa con `onSessionChange(null)` y F2 decide (llevar al login). (25/11)
- F1: datos de prueba en `src/lib/mocks/`. `mockFetch` recibe lo mismo que `fetch` y devuelve un `Response` real (300 ms de demora), así el cliente usa el mismo código que con el backend. Ruta sin manejador → `404 NOT_FOUND` RFC 9457, como el backend. Por ahora solo `GET /capabilities` (`['gps-quality']`); F2 a F6 agregan sus rutas en `handlers.ts`. Se cargan con `import()` dinámico (no entran al bundle si no se usan). (25/11)
- F1: componentes `Loading` y `ErrorMessage` en `src/components/`. `ErrorMessage` acepta cualquier error y muestra `title`, `detail`, la lista `errors` y un botón "Reintentar" opcional. Layout con encabezado, `lang="es"`, diseño desde el celular (botones de 44 px como mínimo) y modo oscuro automático. La página `/` es provisoria (F2 la reemplaza). `/diagnostico` muestra la URL del backend y si se usan datos de prueba, y tiene botones para `GET /capabilities` y para una ruta inexistente (error de prueba). Se deja para las pruebas cruzadas. (25/11)
- F1: pruebas con **Jest 29 + `next/jest`** (entorno `node`, `src/**/*.test.ts`; scripts `test` y `typecheck`). `src/lib/api.test.ts` (11 casos): URL, query y Bearer, body JSON, `204`, error RFC 9457 completo, `401` con token que cierra la sesión, `401` del login que no la toca, sin conexión, error que no es JSON, formato de NestJS, y datos de prueba (capabilities y 404). Verificado: `npm run dev` arranca (`/` y `/diagnostico` → `200`). El cliente, corrido contra el backend real, mostró el `404 NOT_FOUND` con `title` "Recurso no encontrado" y su `detail`, y el `400 VALIDATION_ERROR` con la lista `errors`. CORS desde `localhost:3000` → `Access-Control-Allow-Origin: *`. `build`, `lint` y `typecheck` sin errores. (25/11)
- F2: pantallas `/login`, `/registro` y `/mascotas` (rutas en castellano, como `/diagnostico`); `/` redirige a `/mascotas`. "Mis mascotas" por ahora pide `GET /pets?page=1&limit=20` y muestra el estado vacío o los nombres; F3 la reemplaza por el listado completo. Los modelos del contrato (`AuthToken`, `User`, `Capabilities`, `Pet`) están en `src/lib/types.ts`; las llamadas de sesión (`loginRequest`, `registerRequest`, `fetchMe`, `fetchVariants`, `isEmailTaken`) en `src/lib/auth.ts`. (25/11)
- F2: `SessionProvider` (`src/components/SessionProvider.tsx`, en el layout) guarda `status` (`loading | anonymous | authenticated | error`), el usuario de `/auth/me` y las `variants`; expone `useSession()` (`login`, `register`, `logout`) y `useHasVariant(id)`. Al recargar, si hay token guardado, vuelve a pedir `/auth/me` y `/capabilities` (en paralelo). Si después de un login `/auth/me` falla, se borra el token y el error llega al formulario. Si al recargar falla por red o `5xx` (no `401`), muestra el error con "Reintentar" en vez de cerrar la sesión. (25/11)
- F2: `/capabilities` se pide sin token. `404`, cualquier otro error, sin conexión o una respuesta sin `variants` → `variants = []` (modo base; el acuerdo solo define el `404`, se extendió a todo error para no bloquear el login). Solo se guardan los valores que son texto. (25/11)
- F2: `RequireAuth` protege pantallas: sin sesión → `router.replace('/login?next=<ruta>')`. `GuestOnly` (login y registro): con sesión → lleva a `next`. `next` solo acepta rutas internas (`safeNextPath` en `src/lib/forms.ts`: empieza con `/`, no `//` ni `\`, no vuelve a `/login` ni `/registro`; si no, `/mascotas`). (25/11)
- F2: la sesión se cierra en las demás pestañas: `session.ts` escucha el evento `storage` y avisa a los suscriptores (antes, una pestaña con el token borrado quedaba haciendo pedidos sin token y sin ir al login). Entrar en otra pestaña también se refleja. (25/11)
- F2: formularios con validación en el navegador (`validateLogin`, `validateRegister`): email con formato `x@y.z`, contraseña ≥ 8 (solo en el registro; no se valida el máximo de 72 porque es de nuestro backend, no del acuerdo), nombre obligatorio, "Repetir contraseña" (solo en el navegador, no se manda). El email se manda recortado y en minúsculas; el teléfono vacío no se manda. Los `errors[]` de un `400` se muestran debajo de cada campo (`splitServerErrors`); los de campos desconocidos, en el error general. Login con `401` → mensaje propio "Email o contraseña incorrectos" (no depende del texto de cada backend). Registro con `409 EMAIL_ALREADY_EXISTS` o `EMAIL_TAKEN` → error en el campo email y enlace al login. Componente reutilizable `TextField` (etiqueta, pista, error, `aria-invalid`, `aria-describedby`). (25/11)
- F2: datos de prueba de auth en `src/lib/mocks/auth.ts`: siempre existe `demo@example.com` / `demo1234`; los registrados viven en memoria (se pierden al recargar; a propósito no se guardan contraseñas en el navegador). El token de prueba (`mock.<usuario codificado>`) lleva los datos del usuario, así `/auth/me` funciona después de recargar. Mismos errores que el backend (`400 VALIDATION_ERROR` con `errors`, `409 EMAIL_ALREADY_EXISTS`, `401 INVALID_CREDENTIALS`, `401 UNAUTHORIZED`). `GET /pets` de prueba devuelve siempre una página vacía hasta F3. (25/11)
- F2: pruebas de pantallas con **Testing Library 16 + jsdom** (`jest-environment-jsdom` 29). Jest quedó con dos proyectos: `lib` (`*.test.ts`, Node) y `ui` (`*.test.tsx`, entorno propio `jest.jsdom-env.js` que agrega `fetch`, `Response`, `Headers` y `AbortController` de Node: jsdom no los trae y el `fetch` de Node rechaza las señales de jsdom). `next/navigation` se simula en cada prueba. Pruebas: `src/lib/auth.test.ts`, `src/lib/forms.test.ts`, `src/lib/mocks/auth.test.ts` y `src/app/auth-flow.test.tsx` (registrarse → "Mis mascotas" vacío → salir; sin sesión → login; login con validación, clave incorrecta y vuelta a `next`; email repetido; token rechazado `401` cierra la sesión; cierre desde otra pestaña). 37 pruebas en total. (25/11)
- F2: verificado contra el backend real (Postgres + NestJS en `localhost:3001`) con una prueba temporal (se borró) que recorrió las pantallas: registro con el email en mayúsculas → "Mis mascotas" vacío con nombre y `gps: sí` → salir → login con clave incorrecta → login correcto → registro con el mismo email (`409`). Los usuarios de prueba se borraron de la base. CORS: la consulta previa con `Authorization` responde `204` y la permite. `npm run dev`: `/` → `307` a `/mascotas`; `/login`, `/registro`, `/mascotas` y `/diagnostico` → `200`. `build`, `lint` y `typecheck` sin errores. (25/11)
- B7: `src/gps-quality/classifier.ts`, sin NestJS ni SDK (el módulo `gps-quality` lo crea B8). Además de `accuracyMeters`, `accuracyLevel` y `classifyTrack` exporta lo que B8 va a necesitar: `toGpsReading({ ts, value })` (convierte el `value` sin validar del historial o del estado en `{ ts, lat, lon, hdop, fix }`), `readingQuality(reading)` (nivel y metros de una lectura sola, para `/gps-quality`), `gpsSettingsFromEnv(read)`, `haversineKm`, `DEFAULT_GPS_SETTINGS`, y las listas `ACCURACY_LEVELS` y `FILTER_REASONS` (para Swagger y para el `summary`). No arma el `summary`: eso queda para B8. (25/11)
- B7: normalización de lecturas (`toGpsReading`): `lat`/`lon` solo si son números finitos (si no, `null`, y el punto sale `NO_FIX`; B8 decide si devuelve esos puntos, porque la respuesta declara `lat`/`lon` como `number`); `hdop` solo si es un número finito **mayor que 0** (`0`, negativo, texto o ausente → `null`, es decir `UNKNOWN`, y no se descarta). `fix` se acepta en mayúsculas; si falta o es otro valor se deduce: **con `lat` y `lon` numéricos → `"3d"`**, sin posición → `"none"`. El documento no define el caso "sin `fix`"; se eligió no descartar collares de otros grupos que no lo manden, igual que con el `hdop` faltante. **Avisar al grupo.** (25/11)
- B7: un punto `NO_FIX` (sin fix **o** con la posición fuera de rango) sale con `accuracy: "NONE"` y `accuracyM: null`, aunque traiga `hdop` (§5.1: "sin fix → `accuracyM: null`"). Los umbrales de nivel (`HIGH` ≤ 2, `MEDIUM` ≤ 5) son fijos del §8.2; solo el filtro `LOW_QUALITY` usa `maxHdop`. `accuracyM` quita el error de coma flotante antes de redondear (5.1 → 12.8, no 12.7). (25/11)
- B7: `JUMP`: compara contra el último punto **válido** (los descartados por cualquier regla no sirven de referencia). "Más de 10 minutos" es estricto: a los 10 min justos la regla se aplica. Misma `ts` y otra posición → salto; misma posición → válido. `classifyTrack` ordena una copia por `ts` (sort estable) aunque se espera que lleguen ordenados, y no modifica el array recibido. `ts` sale como `Date` (Nest lo serializa en ISO). `reason` solo aparece en los descartados. Radio de la Tierra: 6371 km. (25/11)
- B7: los defaults 5 y 60 viven en `DEFAULT_GPS_SETTINGS`; `env.validation.ts` los toma de ahí (antes estaban escritos a mano). `gpsSettingsFromEnv((k) => config.get(k))` convierte a número (`ConfigService` puede devolver el texto de `process.env`, como pasó con `JWT_EXPIRES_IN_S`) y usa el default si el valor falta o no es positivo. Pruebas: `src/gps-quality/classifier.spec.ts` (43 casos, incluidos todos los del "Listo cuando"); la suite completa pasa (202), con `tsc`, `lint` y `build` sin errores. (25/11)
- F3: pantallas `/mascotas` (listado), `/mascotas/nueva` (alta) y `/mascotas/[petId]/editar` (edición), en castellano como las de F2. Alta y edición comparten `PetForm` (`src/app/mascotas/PetForm.tsx`). Llamadas y lógica del formulario en `src/lib/pets.ts` (`listPets`, `getPet`, `createPet`, `updatePet`, `deletePet`, `validatePetForm`, `createPetBody`, `updatePetBody`, ...); el `petId` va codificado en la ruta. No hay pantalla de detalle de la mascota: F4/F5 deciden si hace falta. (26/11)
- F3: listado de a **20** por página (`PETS_PAGE_SIZE`), en el orden que da el backend, con "Anterior / Página X de Y · N mascotas / Siguiente" (solo si hay más de una página). La página actual vive en el estado de la pantalla, **no en la URL** (`useSearchParams` obliga a un `Suspense` en el build de Next 14); al volver de editar se arranca en la página 1. Si una página queda vacía (por ejemplo, se borró su única mascota), pasa sola a la anterior. Cada mascota muestra foto o inicial, especie en castellano (`dog/cat/other` → Perro/Gato/Otro; otro texto, tal cual), raza, fecha de nacimiento (`dd/mm/aaaa` si empieza con `YYYY-MM-DD`; si no, el texto tal como llegó) y "Con collar" / "Sin collar" según `deviceId`. (26/11)
- F3: la foto solo se muestra si `photoUrl` es `http(s)` (`safePhotoUrl`), con `<img>` común (no `next/image`, que exige declarar cada dominio), `referrerPolicy="no-referrer"`; si no carga, se muestra la inicial. El formulario solo acepta URLs `http://` o `https://`. (26/11)
- F3: formulario: nombre y especie obligatorios; especie con un desplegable `dog/cat/other` (sin valor elegido al dar de alta). Una especie distinta cargada por otro frontend se agrega como opción y se conserva. Fecha con `<input type="date">` (`YYYY-MM-DD`, no futura; la fecha de "hoy" es la local). Largos máximos iguales a los de nuestro backend (nombre y raza 100, foto 2048), como `maxLength` y validación; el acuerdo no los define. El alta no manda los opcionales vacíos. La edición (`updatePetBody`) manda **solo los campos que cambiaron** respecto de lo que se cargó; un opcional que se vacía va como `null`; sin cambios no hace el `PATCH` y vuelve al listado. Así una fecha que el selector no puede mostrar (otro formato) no se borra si no se toca. Los `errors[]` de un `400` se muestran en su campo (`splitServerErrors`, como en F2). Al guardar → `router.push('/mascotas')`. (26/11)
- F3: baja con `ConfirmDialog` (`src/components/ConfirmDialog.tsx`, reutilizable): `role="alertdialog"`, foco inicial en "Cancelar", `Escape` o clic afuera cancelan (no mientras se borra), `Tab` queda dentro del diálogo y el foco vuelve al botón que lo abrió. Si la mascota tiene collar, el diálogo avisa que queda desvinculado (regla 2 del acuerdo). Si el borrado falla, el error se ve dentro del diálogo; un `404` se toma como "ya no estaba" (otra pestaña la borró) y se recarga la lista. El resultado se anuncia en una zona `role="status"`. Componente nuevo `SelectField`, igual a `TextField` para `<select>`. (26/11)
- F3: edición de una mascota inexistente o ajena → se muestra el `404` del backend con "Volver a Mis mascotas" y **sin** "Reintentar"; otros errores sí lo tienen. (26/11)
- F3: datos de prueba: `src/lib/mocks/pets.ts` imita las 5 rutas de mascotas de nuestro backend (aislamiento con `404 PET_NOT_FOUND`, `400 VALIDATION_ERROR` con los mismos mensajes, paginación con `page`/`limit` validados, más nueva primero, `deviceId` ignorado, `204` al borrar). Los manejadores ahora aceptan parámetros (`/pets/:petId`, `matchPath` en `handlers.ts`, que llegan en `req.params`). El usuario demo arranca con dos mascotas (Firulais y Michi, sin collar); la prueba de F2 que entraba como demo ahora espera ver "Firulais". (26/11)
- F3: pruebas: `src/lib/pets.test.ts` (rutas, textos, validación y cuerpos), `src/lib/mocks/pets.test.ts` (datos de prueba) y `src/app/mascotas/pets-flow.test.tsx` (listado, alta con validación, `400` del backend en un campo, edición parcial, especie fuera de la lista, `404` de mascota ajena, baja con diálogo y `Escape`, paginación y vuelta a la página anterior, error del listado con "Reintentar" y error de borrado dentro del diálogo). 69 pruebas en total; `typecheck`, `lint` y `build` sin errores. Verificado contra el backend real (Postgres + NestJS) con una prueba temporal (se borró): vacío → alta con todos los campos → listado → edición (nombre y raza borrada; el resto quedó igual) → `400` de especie larga en su campo → baja → vacío; mascota de otro usuario → `404` "Mascota no encontrada"; 21 mascotas → 2 páginas, más nueva primero, borrar la de la página 2 vuelve a la 1. Los usuarios de prueba se borraron de la base. CORS: la consulta previa de `PATCH` y `DELETE` con `Authorization` desde `localhost:3000` responde `204` y los permite. `npm run dev`: `/mascotas`, `/mascotas/nueva` y `/mascotas/abc123/editar` → `200`. (26/11)
- F4: pantalla por mascota `/mascotas/[petId]/collar` ("Collar de <nombre>"), a la que se llega con el botón "Collar" de cada mascota en el listado (`PUT /pets/{petId}/device` necesita la mascota, así que no hay una pantalla general de collares). Tiene tres partes: "Collar actual" (nombre, estado, última conexión y "Desvincular"), "Emparejar un collar nuevo" (solo si la mascota no tiene collar) y "Collares disponibles" (`GET /devices`). Llamadas y funciones puras en `src/lib/devices.ts` (`createPairingCode`, `listDevices`, `linkDevice`, `unlinkDevice`, `pairingLabel`, `secondsLeft`, `formatCountdown`, `formatLastSeen`, `deviceLabel`, `describeLinkError`); modelos `Device` y `PairingCode` en `types.ts`. (26/11)
- F4: `GET /devices` se pide en **una sola página con `limit=100`** (un usuario tiene pocos collares); si `meta.total` es mayor, se avisa "Se muestran N de M". La lista muestra todo lo que devuelve el backend, sin filtrar en el frontend: libre → "Vincular a <mascota>" (deshabilitado si la mascota ya tiene collar, con el aviso "primero desvinculá el actual"); vinculado a esta mascota → "Vinculado a <mascota>"; vinculado a otra → "Vinculado a otra mascota" (sin el nombre, para no pedir cada mascota). Botón "Actualizar lista". Si una actualización falla, la lista anterior queda visible con el error arriba. (26/11)
- F4: código de emparejamiento: `label` = "Collar de <nombre>" (recortado a 100, el máximo de nuestro backend). Se muestra grande, con "Vence en m:ss" según el **reloj del navegador** contra `expiresAt` (verificado: el reloj de la PC coincide con el de Ovenbird), y los pasos para la app Ovenbird Smart. Los pasos son genéricos (encender la unidad cerca del celular con Bluetooth, agregar un dispositivo en la app, ingresar el código), porque ningún documento describe las pantallas de la app. **Ajustarlos cuando se pruebe con el celular.** Mientras el código está vigente y la mascota no tiene collar, la lista se vuelve a pedir **cada 10 s** (`DEVICES_POLL_MS`). Un código vencido muestra "El código venció" y "Generar otro código". Si `expiresAt` no es una fecha válida (otro backend), no hay cuenta regresiva y el código se toma como vigente. El código real tiene el formato `LCK-DB2` (verificado), no solo números. (26/11)
- F4: errores al vincular (`describeLinkError`), con mensaje propio y conservando `status`/`code`: `409 DEVICE_ALREADY_LINKED` → "Ese collar ya está vinculado" (si es de otra mascota tuya, desvinculalo desde ella); `409 PET_ALREADY_HAS_DEVICE` → "<mascota> ya tiene collar" (y se vuelve a pedir la mascota para mostrar el collar que tiene); `404 DEVICE_NOT_FOUND` → "El collar no está disponible"; otro `409` (de otro backend) → "No se pudo vincular el collar" con su `detail`; el resto se muestra tal cual. Después de cada intento se actualiza la lista. Al vincular, se oculta el código y se anuncia "Listo: <collar> quedó vinculado a <mascota>" en una zona `role="status"`. (26/11)
- F4: desvincular usa `ConfirmDialog` (el de F3). Con `204`, la mascota queda sin collar en pantalla enseguida. Un `404` (otra pestaña ya lo había desvinculado, o la mascota ya no existe) se toma como hecho y se vuelve a pedir la mascota, igual que la baja de F3. Una mascota ajena o inexistente muestra el `404` del backend sin "Reintentar", como la edición. (26/11)
- F4: datos de prueba en `src/lib/mocks/devices.ts`, con las mismas reglas y errores que B5: regla 3 con la ventana `[expiresAt − 10 min, expiresAt]`, el dispositivo virtual (`virtual-0001`) se vincula sin código, `400` con un `deviceId` inválido, `409` (los dos), `404 DEVICE_NOT_FOUND` y `404 DEVICE_NOT_LINKED`. Generar un código simula el uso de la app: un "collar nuevo" aparece a los 3 s (`resetMockDevices({ pairingDelayMs })` lo cambia en las pruebas). El vínculo vive en `Pet.deviceId` del mock de mascotas, que ahora exporta `findOwnedMockPet`, `mockPetsOf`, `mockPetWithDevice`, `setMockPetDevice`, `publicPet` y `petNotFound`; borrar una mascota libera su collar. (26/11)
- F4: pruebas: `src/lib/devices.test.ts`, `src/lib/mocks/devices.test.ts` y `src/app/mascotas/[petId]/collar/device-flow.test.tsx` (enlace desde el listado; emparejar con código, cuenta regresiva y pasos → el collar aparece → vincular; desvincular con diálogo y cancelar; desvincular con `404`; los dos `409`; mascota ajena; código vencido; `502` de Ovenbird con "Reintentar"). 95 pruebas en total; `typecheck`, `lint` y `build` sin errores. (26/11)
- F4: prueba manual contra el backend real (Neon + Ovenbird) con un usuario nuevo. Por la API: `POST /pairing-codes` → `201` (`LCK-DB2`, vence a los 10 min); `GET /devices` vacío (el virtual no pasó por un código, regla 3 de B5); `PUT` del dispositivo virtual (`0523e8a8-…`) → `200`; `GET /devices` lo muestra con el `petId`. En la pantalla (prueba temporal que se borró): "Collar actual: Michi de prueba · Visto el 23/11/2026 · En línea" y "Vinculado a Firulais" en la lista → "Desvincular" + confirmar → "todavía no tiene collar", la lista queda vacía y la mascota con `deviceId: null` → "Emparejar collar" mostró un código real con "Vence en 10:00". CORS: la consulta previa de `PUT`, `DELETE` y `POST` desde `localhost:3000` responde `204`. `npm run dev`: `/mascotas` y `/mascotas/abc123/collar` → `200`. El usuario de prueba se borró y el dispositivo virtual quedó libre. **Falta la prueba con la app en el celular** (ver "Pendientes externos"). (26/11)
- F5: **`DeviceMap` sí permite dibujar encima, con límites** (leído en `node_modules/@ovenbird/react`: `README.md`, `dist/index.d.ts` y `dist/index.js`; el paquete no trae ejemplos aparte del README). (1) **Círculos:** prop `zones?: MapZone[]` con `{ id, center: [lat, lon], radiusM, label? }` → `L.circle` de Leaflet con `radius` en metros y `label` como tooltip. El color es **fijo** (`#0b6e4f`, borde de 1 px): no se puede pintar por `accuracy`. Además, el efecto que arma el mapa depende de `zones`: **cada cambio del array destruye y vuelve a crear todo el mapa** (vuelve a la vista inicial fija de Mar del Plata, zoom 13, y pierde el zoom del usuario). (2) **Líneas:** solo `showTrail` + `trailMinutes`, que dibuja el historial **crudo** de Ovenbird (últimos N min, `limit=200`, saltea solo `fix: none` y sin lat/lon), con color fijo. No aplica nuestro filtro (`LOW_QUALITY`/`JUMP`) y no acepta puntos propios. (3) No da acceso al mapa de Leaflet ni acepta `children`; `renderPopup` se dibuja una sola vez al crear el marcador. (4) El mapa no usa SSE: pide el `status` de cada collar cada 5 s; `followDeviceId` lo centra en cada actualización. **Consecuencias para F6:** el círculo de precisión se puede hacer con `zones`, de un solo color, armando el array con `useMemo` para que cambie solo cuando cambia la lectura (si no, el mapa se rearma en cada render). Su centro tiene que salir de la `location` de `useDeviceStatus`, porque `/gps-quality` no trae `lat`/`lon`. El color por nivel va en el indicador de al lado. La pantalla "Recorrido" (línea con puntos válidos y descartados en gris) **necesita un mapa propio**: `leaflet` 1.9.4 ya está instalado como dependencia de `@ovenbird/react`; `react-leaflet` habría que agregarlo. (26/11)
- F5: pantalla `/mapa` (`src/app/mapa/`: `page.tsx`, `MapScreen.tsx`, `LiveStatus.tsx`), con el enlace "Mapa" en el encabezado. Llamadas y lógica pura en `src/lib/map.ts`. Se pide en paralelo `POST /embed-token` **sin parámetros** (todos los collares del usuario, como pide la regla 5) y las mascotas (`GET /pets` de a 100, todas las páginas, hasta 10) para quedarse con las que tienen collar. Cualquier `409` del token se toma como "sin collares vinculados" (el acuerdo solo define `NO_LINKED_DEVICES` para esta ruta): no se monta el mapa y se muestra un mensaje con el botón "Vincular un collar" (a `/mascotas`), sin `role="alert"`. Si el token sale bien pero ninguna mascota tiene collar (carrera con otra pestaña), se muestra lo mismo. Otro error (por ejemplo `502`) → `ErrorMessage` con "Reintentar". (26/11)
- F5: `getToken` (`embedTokenSource`) entrega en la primera llamada el token que ya se pidió para saber si había collares, y después siempre pide uno nuevo al backend (el SDK lo vuelve a pedir cuando vence o ante un `401`, y en ese caso no sirve devolver el mismo). La función se crea con `useMemo` y no cambia: el SDK arma su cliente con `useMemo([baseUrl, getToken])`, así que una función nueva en cada render rearmaría el mapa y la conexión SSE. (26/11)
- F5: `DeviceMap` recibe todos los `deviceId` y `followDeviceId` = el collar de la mascota elegida. Se elige en una lista de botones (`aria-pressed`) o tocando el punto en el mapa (`onMarkerClick`). Arranca elegida la primera del backend (la más nueva). Alto fijo de 380 px. **No se usa `showTrail`:** dibujaría el recorrido sin filtrar, justo lo que la variante tiene que evitar. (26/11)
- F5: **criterio de conexión (unidad y collar).** El `online` de Ovenbird es el de la **unidad** (su conexión con la app y la nube) y se muestra con `OnlineBadge` en la fila "Unidad". El DP `collar_online` (acuerdo §4.5) dice si el **collar** le habla a la unidad: fila "Collar" con "Conectado" / "Sin señal" / "Sin datos" (se acepta `true/false` o `1/0`; otro valor = sin datos). El título de la ficha (`describeLiveStatus`) sigue este orden: unidad desconectada → "Unidad sin conexión" (con la última vez visto); `collar_online = false` → "Collar sin señal"; sin `collar_online` → "Unidad en línea" ("No hay datos de la conexión entre el collar y la unidad"); posición vieja → "En línea, sin posición reciente"; si no, "En línea". Así nunca dice "En línea" a secas con el collar desconectado; el único "En línea" restante es el de `OnlineBadge`, que queda en la fila "Unidad". (26/11)
- F5: **pérdida o demora visible.** La ficha siempre muestra "Última posición hace N min" (hora del DP `location`) y "Visto hace N min" (`lastSeenAt` de la unidad); los textos se recalculan cada 15 s aunque no lleguen datos. La posición se marca como vieja (recuadro de aviso con ⚠) si pasó más de `max(2 × report_interval_s + 30 s, 60 s)`, el mismo plazo del criterio de `collar_online`, cuando el DP `report_interval_s` viene entre 5 y 3600. Si no viene, el plazo es **5 minutos** (`DEFAULT_STALE_MS`). Si la última lectura llegó sin fix o sin lat/lon, se avisa que el mapa sigue mostrando la posición anterior (el SDK no mueve el marcador en ese caso). Si nunca llegó una posición, también se marca. `useDeviceStatus` nunca borra su `error` después de reconectar, así que el error se muestra solo si no hay ningún estado; con estado, la demora se ve por la antigüedad de los datos. (26/11)
- F5: batería con `BatteryIndicator` (`battery_pct` si es número; si no, "Sin datos"). Posición con 5 decimales. No se muestra HDOP ni precisión: eso es F6. Error de `useDeviceStatus` sin estado → "No se pudo leer el estado en vivo", con el motivo del SDK (por ejemplo "Ovenbird 403"). Mientras conecta: "Conectando con el collar de <mascota>…". (26/11)
- F5: con `NEXT_PUBLIC_USE_MOCKS=true` igual se piden el token y las mascotas a los datos de prueba (así funcionan la lista y el caso "sin collares"), pero en lugar de `OvenbirdProvider`, `DeviceMap` y la ficha se muestra el aviso "Mapa no disponible con datos de prueba". Datos de prueba nuevos: `POST /embed-token` en `src/lib/mocks/devices.ts`, con las reglas de B6 (sin parámetros, `petId`, `deviceIds` → `403 DEVICE_NOT_OWNED`, `409 NO_LINKED_DEVICES`, `ttlS` 1..3600) y los mismos `title`/`detail` del backend. El token de prueba es `mock-embed.<ids>`. (26/11)
- F5: `formatAgo` ("hace 5 min", "el 23/11/2026") se agregó en `src/lib/devices.ts`; `formatLastSeen` de F4 ahora lo usa (mismos textos). Variables de color nuevas en `globals.css`: `--ok`, `--warn` y `--warn-bg` (con modo oscuro), y la clase `badge-bad`. (26/11)
- F5: pruebas: `src/lib/map.test.ts` (token y mascotas con collar, `getToken`, lectura de DPs, plazo de "vieja", todos los casos de `describeLiveStatus`), `formatAgo` en `devices.test.ts`, `POST /embed-token` en `mocks/devices.test.ts` y `src/app/mapa/map-flow.test.tsx`, con `@ovenbird/react` simulado (sin collares sin montar el mapa, aviso con datos de prueba, `deviceIds` y `followDeviceId` al elegir en la lista o tocar el punto, `getToken` estable que reutiliza el primer token, collar sin señal sin "En línea" a secas, posición vieja marcada, todo conectado, error del SDK, `502` del token con "Reintentar"). 120 pruebas en total; `typecheck`, `lint` y `build` sin errores. (26/11)
- F5: prueba manual contra el backend real (Neon) y Ovenbird, con un usuario nuevo y el dispositivo virtual (`0523e8a8-…`). Por la API: `POST /embed-token` sin collares → `409 NO_LINKED_DEVICES`; después de vincular el virtual, `200 { token, expiresAt }`. **Origen:** `http://localhost:3000` está cargado en el proyecto de Ovenbird (confirmado por Laura) y verificado. El preflight de `/v1/embed/devices` responde `204` con `Access-Control-Allow-Origin: http://localhost:3000` (permite `Authorization` y `Last-Event-ID`), y `devices`, `status`, `history` y `stream` (SSE, `: connected`) responden `200` con ese encabezado. Un origen no autorizado recibe `403 cors_forbidden`, así que en I2 hay que cargar la URL desplegada. Pantalla con el **SDK real** (prueba temporal en jsdom que se borró, con el `Origin` agregado como lo haría el navegador): el marcador "Michi de prueba" apareció en el mapa, se inyectaron los estilos `ob-` y se pidió **un solo** `embed-token` (el SDK usó el primero). La ficha mostró "En línea, sin posición reciente · ⚠ Última posición el 23/11/2026 · Unidad: En línea, visto el 23/11/2026 · Collar: Conectado · Batería 86% · -38.00550, -57.54260". El dispositivo virtual dice `online: true`, pero sus datos son del 23/11: es justo el caso de demora que la pantalla tiene que hacer visible. `npm run dev`: `/mapa`, `/mascotas` y `/mascotas/abc/collar` → `200`. El usuario de prueba se borró y el dispositivo virtual quedó libre. **No se vio en un navegador de verdad** (no había uno disponible en la sesión): falta mirarlo en Chrome, en el celular y en el escritorio. (26/11)
- F4: **probado con la app Ovenbird Smart** (en modo simulado, en Chrome, por Laura Tolaba): se generó un código en la pantalla "Collar", se ingresó en la app, el collar apareció en "Collares disponibles" y se vinculó a la mascota Patroclo; después se vio en `/mapa` con su ficha de estado. El collar es `265fe15e-…` (`OB-EE10`, `ob.lora.unit`, `connection: ble-bridge`), con `metadata` vacía, así que no es el dispositivo virtual: entró por la regla 3 (apareció durante el código). Se sacó de "Pendientes externos". No se probó con la unidad real del subgrupo firmware (queda para I1), ni se revisó si los pasos genéricos de la pantalla coinciden con los de la app. (27/11)
- F4: los pasos de la pantalla "Emparejar collar" (encender la unidad cerca del celular con Bluetooth, agregar un dispositivo en la app Ovenbird Smart e ingresar el código) **coinciden con la app** en modo simulado (revisado por Laura Tolaba). No hace falta ajustarlos: queda resuelto lo que se había dejado abierto en la decisión del código de emparejamiento de F4 y en la de la prueba con la app. Falta confirmarlo con la unidad real (I1). (27/11)
- B8: módulo `gps-quality` (`src/gps-quality/`): `GpsQualityController` (tag Swagger `gps-quality` y `@ApiExtension('x-variant', 'gps-quality')` en cada ruta), `GpsQualityService`, `DayLocationCache` (caché del historial del día), DTOs en `gps-quality.dto.ts` y fechas en `gps-time.ts`. Importa `PetsModule` (`findOwnedPetOrThrow`) y `OvenbirdModule`. Error nuevo: `409 PET_HAS_NO_DEVICE`. Si el collar ya no existe en Ovenbird sale el `404 DEVICE_NOT_FOUND` del gateway. Los umbrales salen de `GPS_MAX_HDOP` y `GPS_MAX_SPEED_KMH` (`gpsSettingsFromEnv`, una sola vez al arrancar); B9 los reemplazaría por los de la mascota. (27/11)
- B8: **carga de pedidos de `/gps-quality` (caché del día).** Sin caché, cada consulta pediría el historial desde las 00:00: con un reporte cada 15 s son hasta ~5300 puntos y **63 pedidos** a Ovenbird (≈ 19 s; 27 pedidos, ≈ 8 s, con la paginación por `ts` que se agregó después), repetidos cada 30 s por cada pantalla abierta. `DayLocationCache` guarda en memoria, por collar, los puntos **crudos** de `location` del día: la primera consulta trae todo el día y las siguientes piden solo desde la última vez menos 5 min (`SYNC_OVERLAP_MS`, por si un punto llega con demora; con reportes cada 5 a 15 s entra en un pedido). Como mucho un pedido de historial cada 15 s por collar (`MIN_SYNC_INTERVAL_MS`), aunque haya varias pantallas, y dos consultas simultáneas comparten el mismo pedido. **No crece sin límite:** nunca guarda puntos de antes del inicio del día (menos el contexto); en cada consulta, de cualquier collar, descarta las entradas de días anteriores y las de collares que no se consultan hace más de 15 min (`IDLE_TTL_MS`: se cerró el mapa, o el collar se desvinculó y ya nadie lo pide; mientras la pantalla refresca cada 30 s nunca vence), y como tope guarda 50 collares (descarta el usado hace más tiempo). La limpieza corre al llegar una consulta, no con un temporizador: sin consultas, lo que queda está acotado por esos 50 collares de un día. Resultado: cada refresco cuesta 1 pedido de estado + como mucho 1 de historial. Se guardan puntos y no la clasificación, así un cambio de umbrales se aplica enseguida sin volver a pedir nada. **Límites:** la primera consulta del día (o después de reiniciar el backend) es la lenta (a las 23:59, 27 pedidos con la paginación por `ts`; eran 63); `filteredCount` puede atrasar hasta 15 s; un punto que llega a Ovenbird más de 5 min tarde (con su `ts` original) no se cuenta hasta el día siguiente (el documento §6 dice que la unidad no publica posiciones viejas, así que no debería pasar); el caché es por proceso. Se descartó "guardar `filteredCount` unos minutos": cada vez que vence vuelve a costar los 63 pedidos y esa consulta tarda ~19 s (con la paginación por `ts`, 27 pedidos y ~8 s: sigue sin convenir). (27/11)
- B8: **estimación de `/gps-track`** (sin caché: cada consulta va a Ovenbird). Contado con el `OvenbirdGateway` real contra un Ovenbird falso que corta en 200 puntos (los más viejos, como el real), con un reporte cada 15 s. **Con la paginación por `ts` (la actual, ver más abajo): 1 h → 2 pedidos; 24 h (el default) → 30 (≈ 9 s); 7 días → 204 pedidos (≈ 1 min)** para 40.361 puntos; con un reporte cada 60 s, 24 h → 9 y 7 días → 57 (≈ 17 s). Es casi el mínimo posible (7 días necesitan al menos 202 pedidos de 200). Lo que sigue en esta decisión es la estimación original, con la partición en dos de B4: 1 h → 3, 24 h → 64, 7 días → 442. Tiempos medidos con las credenciales, desde la PC de Laura: `devices.status` ~265 ms y `devices.history` de 200 puntos ~300 ms (el primer pedido, que además pide el token, ~2,5 s). O sea ~0,3 s por pedido de a uno (como decidió B4): **24 h ≈ 20 s y 7 días ≈ 2 min 15 s**, más ~5 MB de JSON con `includeFiltered=true`. Con un reporte cada 60 s: 24 h → 16 pedidos, 7 días → 106 (~30 s). **No se aplicó nada más en B8.** Recomendaciones (avisar al grupo): en F6, rango inicial corto (por ejemplo, la última hora) y un aviso de espera en los rangos largos; cambiar la paginación del gateway (ver la decisión siguiente); si hacen falta rangos de días, la opción B (tabla propia con `events.subscribe`). (27/11)
- B8: **qué devuelve Ovenbird cuando el historial corta en `limit`** (verificado el 27/11 con el historial de `battery_pct` del collar de Patroclo, `265fe15e-…`, que reporta cada ~3 s). Devuelve **los `limit` puntos más viejos del rango, en orden ascendente** por `ts`. Con `limit: 10` en 03:00:00–03:02:00 (17 puntos) vinieron los 10 primeros (03:00:00 … 03:00:27), y en 03:01:30–03:05:00 (40 puntos) los 10 primeros (03:03:02 … 03:03:29), nunca los últimos. `from` y `to` **incluyen** las puntas (un punto con `ts` igual a `from` o a `to` viene). Sin `from` ni `to` devuelve los más viejos de **todo** el historial, no los últimos. Pidiendo de a 10 y siguiendo desde el `ts` del último punto devuelto, se recorrió cada rango completo sin perder ni repetir puntos (17 en 2 pedidos, 40 en 5). **Sí permite bajar la cantidad de pedidos:** en vez de partir en dos cuando una parte vuelve llena, el gateway puede seguir desde el último `ts` (como un cursor). Con un reporte cada 15 s: 1 h → 2 pedidos (hoy 3), **24 h → 30 (hoy 64, ≈ 9 s), 7 días → ~203 (hoy 442, ≈ 1 min)**, y la primera carga del día de `/gps-quality` a las 23:59 → ~27 en vez de 63. Es el mínimo posible con `limit` 200, pero 7 días siguen tardando ~1 min. Cuidado: si más de 200 puntos tuvieran el mismo `ts` habría que cortar (hoy el gateway ya une los puntos con el mismo `ts`). Se aplicó en el gateway después (ver la decisión siguiente). (27/11)
- B8: **`getLocationHistory` sigue desde el `ts` del último punto** en lugar de partir en dos (`collectHistory` en `src/ovenbird/ovenbird.gateway.ts`). Sigue pidiendo de a un día y de a un pedido por vez, sin paralelizar. Dentro de cada día: si un pedido vuelve con 200 puntos, el siguiente pide desde el `ts` más alto recibido hasta el fin de la parte. Ese punto vuelve a llegar (`from` es inclusivo) y se descarta porque los puntos se guardan por `ts`. Cuando un pedido trae menos de 200 puntos, la parte está completa. Para no quedar en un bucle, el inicio avanza en cada pedido: si los 200 puntos tienen todos el mismo `ts`, se sigue **1 ms después** (no se pierde nada: los puntos con el mismo `ts` ya se guardaban como uno solo); si Ovenbird devolviera solo puntos anteriores al `from` pedido (por ejemplo, si ignorara `from`), se corta con una advertencia en el log. Se sacó `HISTORY_MIN_SPLIT_MS`. Pruebas en `src/ovenbird/ovenbird.gateway.spec.ts`: el historial falso imita a Ovenbird (los más viejos primero, puntas incluidas). Casos: 450 puntos en 3 pedidos que arrancan en el último del anterior, un día cada 15 s en **29 pedidos** (eran 63), 250 puntos con el mismo `ts` (sigue 1 ms después), el mismo caso con el `ts` igual al inicio, Ovenbird que ignora `from` (corta) y un pedido por vez (nunca hay dos en curso). 284 pruebas en total; `tsc` y `lint` sin errores. **Verificado contra Ovenbird real**, con el gateway nuevo y un SDK envoltorio que cambia el DP por `battery_pct` (el collar de Patroclo no tiene historial de `location`). En 02:50–03:40 del 27/11 trajo 262 puntos en 2 pedidos, los mismos y en el mismo orden que una referencia armada con ventanas de 1 min. (27/11)
- B8: **contexto antes del rango.** El primer punto de un rango no tiene contra qué compararse para un `JUMP`, así que se piden **10 min antes de `from`** (`TRACK_CONTEXT_MS = JUMP_MAX_GAP_MS`: un punto válido más viejo ya no cuenta para la regla). Esos puntos se clasifican pero no se devuelven ni se cuentan en `summary`. Lo mismo para `filteredCount`: el historial del día se pide desde las 23:50 del día anterior (hora argentina) y solo se cuentan los descartes desde las 00:00. Cuesta como mucho un pedido más (24 h → 64 en vez de 63). Límite aceptado: los puntos de contexto se clasifican sin su propio contexto (uno que en realidad era un salto podría tomarse como válido). (27/11)
- B8: **`lastFixAt` = `ts` del DP `location`, tal como llega**, aunque sea muy anterior a `lastSeenAt` (por ejemplo, el 10/11/2024 del collar simulado) o esté en el futuro. No se reemplaza por `lastSeenAt` ni por otra hora: así F5/F6 pueden mostrar que la posición es vieja (como pidió Laura). Solo una hora inválida o en 0 (1970) da `null`: el SDK convierte un `ts` ausente en una fecha inválida, y `toISOString()` daría un `500`. La regla del §5.1 ("si llegó en 0, se usa la hora en que la registró la plataforma") la resuelve la plataforma; si igual llega 0, no se usa `lastSeenAt` porque es la hora de cualquier DP y haría parecer reciente una posición sin hora. (27/11)
- B8 → **B9:** con la opción A no se guarda ninguna clasificación, así que cambiar los umbrales **recalcula todo**: el recorrido de cualquier rango y también `filteredCount` del día (enseguida, porque el caché guarda puntos crudos). Eso contradice `docs/API_Calidad_GPS.md` §5.3 ("se aplica a las lecturas nuevas; las ya clasificadas no se recalculan"). B9 tiene que decidir: documentar la diferencia (y avisar al grupo; en la demo, cambiar un umbral muestra el efecto en todo el recorrido) o guardar las clasificaciones (opción B). (27/11)
- B8: **`includeFiltered` acepta solo `true` o `false`, en minúsculas.** Cualquier otro valor (vacío, `1`, `TRUE`, `yes` o el parámetro repetido) → `400 VALIDATION_ERROR` con `errors: [{ field: "includeFiltered", ... }]`, documentado en Swagger. No se usó el DTO del §9 (`value === 'true'`), que toma cualquier error de tipeo como `false` y esconde los descartados sin avisar. Sin el parámetro → `false`. (27/11)
- B8: **`from`/`to`:** ISO 8601 en formato extendido (`2026-11-22T10:00:00Z`, con fracción u offset `-03:00`). Una fecha con hora y **sin zona se toma en UTC** (`Date.parse` la tomaría en la hora local del servidor); una fecha sola (`2026-11-22`) es las 00:00 UTC. Fechas imposibles (`2026-02-30`), semanas (`2026-W47-1`), formato básico o números → `400` en ese campo. **Sin `from`: `to − 24 h`**, que sin `to` es "ahora − 24 h" como dice el documento (con un `to` pasado, "ahora − 24 h" daría `to <= from`). `to` no se recorta a "ahora". El rango incluye las dos puntas; `to <= from` o más de 7 días (estricto: 7 días justos vale) → `400 VALIDATION_ERROR` en el campo `to`. El rango se valida antes de buscar la mascota (un `400` sale antes que un `404`/`409`). La respuesta devuelve `from`/`to` con el default aplicado, en ISO con milisegundos. (27/11)
- B8: respuestas. `/gps-quality`: `fix` y `hdop` normalizados como en B7 (sin `fix` y con posición → `"3d"`; `hdop` ≤ 0 → `null`); una posición fuera de rango con fix 3D da `accuracy: "NONE"` y conserva el `fix` que llegó. Sin DP `location` → `NONE`, `fix: "none"` y el resto en `null` (§5.1). `filteredSince` = 00:00 hora argentina con offset fijo UTC−3 (Argentina no tiene horario de verano desde 2009), sin base de zonas horarias. `/gps-track`: `points` ordenados por `ts`; los puntos sin `lat`/`lon` no van en `points` (ni con `includeFiltered`) pero cuentan en `totalPoints` y en `NO_FIX`; `reason` solo en los descartados; `filteredByReason` siempre trae las tres claves. Un punto con `ts` inválido se ignora (y va al log). No se agregaron campos al documento (por ejemplo, `deviceId` en `/gps-track`). (27/11)
- B8: `invalidFields(errors)` en `src/common/errors/validation.ts` arma el `400 VALIDATION_ERROR` con la lista de campos; lo usan el `ValidationPipe`, `resolveTrackRange` y `tooManyDevices` de B6 (antes lo armaba a mano). `PetIdParamDto` ahora tiene `@ApiProperty`: hasta B8, **ninguna** ruta con `{petId}` declaraba ese parámetro en Swagger y "Try it out" no dejaba cargarlo. (27/11)
- B8: pruebas: `src/gps-quality/gps-time.spec.ts`, `day-location-cache.spec.ts` (primera carga, menos de 15 s sin pedir, solo lo nuevo + 5 min, nunca antes del inicio, cambio de día, pedidos simultáneos, error de Ovenbird, puntos fuera de rango, límite de 50 collares y la limpieza: días anteriores, collares sin consultar hace más de 15 min, nada antes del inicio del día), `gps-quality.service.spec.ts` (respuesta normal, sin lecturas, sin fix, sin HDOP, fix 2D, `lastFixAt` de 2024 e inválido, contexto antes de las 00:00, caché, cambio de día, `includeFiltered`, contexto antes de `from`, extremos del rango, defaults, rangos inválidos, 7 días justos, umbrales del `.env`, `409`/`404`/`502`) y `test/gps-quality.http.spec.ts` (`401`, forma de las dos respuestas, `includeFiltered` y `from` inválidos → `400`, `409`, `404`, y en Swagger el tag, `x-variant`, `petId` e `includeFiltered` documentado). 279 pruebas en total (275 + 4 de la limpieza del caché, agregadas después); `tsc`, `lint` y `build` sin errores. El backend compilado arranca con el módulo nuevo y `/api/docs-json` muestra las dos rutas con su tag y `x-variant`. (27/11)
- B8: **prueba manual pendiente** (ver "Pendientes externos"): ni el collar simulado de la app ni el dispositivo virtual generan historial de `location`. **Corrección:** las credenciales de Ovenbird del `backend/.env` **funcionan** (confirmado por Laura: `POST /pairing-codes` → `201` el 27/11 a las 09:37 con `npm run start:dev`). El `401 invalid_client` que se anotó acá venía del script de consulta de Claude, que leía el `.env` sin recortar los valores: `OVENBIRD_CLIENT_ID` tiene un espacio después del `=`, que dotenv (el que usa el backend) recorta y el script no. Nadie regeneró el secreto. (27/11)
- B8: en Windows con `core.autocrlf=true`, `npm run lint` (tiene `--fix`) pasa **todos** los archivos de CRLF a LF: Git los marca como modificados aunque no cambió su contenido (`git diff --stat` no los muestra). Antes de hacer commit, devolverlos con `git checkout -- <archivo>`, o correr ESLint sin `--fix` y con `--rule '{"prettier/prettier": ["error", {"endOfLine": "auto"}]}'`. (27/11)
- Fin de línea (fuera del plan): **resuelto el problema de la nota anterior** para todo el repo. `.gitattributes` raíz pasa de `* text=auto` a `* text=auto eol=lf` (y marca como `binary` PDF e imágenes): Git saca los archivos de texto con LF también en Windows, sin importar `core.autocrlf`. `backend/.prettierrc` declara `"endOfLine": "lf"` (era el valor por defecto de Prettier 3; queda escrito para que coincida con Git). En el índice ya estaba todo en LF, así que no cambió el contenido de ningún archivo. **En una copia ya clonada** puede quedar algún archivo con CRLF del lado de trabajo: si `lint` lo pasa a LF y `git status` lo marca, `git add <archivo>` lo limpia (el contenido es el mismo y no queda nada para commitear). Verificado en Windows: después de `npm.cmd run lint` en `backend` y en `frontend` (`next lint` no tiene `--fix`), `git status` no muestra archivos modificados. (27/11)
- F6: todo lo de la variante depende de `useHasVariant('gps-quality')` (`GPS_VARIANT` en `src/lib/gpsQuality.ts`). Sin la variante: en `/mapa` no hay indicador, ni círculo (`zones` queda sin pasar, como en F5), ni enlace al recorrido; en "Mis mascotas" no aparece "Recorrido"; `/mascotas/{id}/recorrido` abierta a mano dice que el backend no ofrece la calidad de GPS y **no pide nada** (ni la mascota). Probado con `variants: []`, con otra variante y con `/capabilities` en `404`: ninguna llamada a `/gps-*` y la ficha de F5 sigue igual. Llamadas, normalización y textos en `src/lib/gpsQuality.ts`; modelos `GpsQuality`, `GpsTrack`, `GpsTrackPoint`, `GpsAccuracy` y `GpsFilterReason` en `types.ts`. Las respuestas se normalizan (`normalizeGpsQuality`, `normalizeGpsTrack`): un `accuracy` desconocido → `UNKNOWN`, `accuracyM` ≤ 0 o que no es número → `null`, fechas inválidas → `null`, puntos sin `lat`/`lon` válidos o sin `ts` válido se descartan y se ordenan por `ts`, para que el backend de otro grupo con la variante no rompa la pantalla. (27/11)
- F6: **indicador** (`src/app/mapa/GpsQualityIndicator.tsx`) debajo del mapa, antes de la ficha de F5. Color por `accuracy`: `HIGH` verde (`--ok`), `MEDIUM` amarillo (variable nueva `--gps-medium`), `LOW` rojo (`--danger`), `UNKNOWN` y `NONE` gris. Textos (`describeGpsQuality`): "Precisión alta/media/baja" + "±3 m · hace 1 min" (metros con coma decimal); `UNKNOWN` → "Precisión desconocida" + "El collar no informa el HDOP · hace N min"; `NONE` sin `lastFixAt` → "Sin posición GPS" + "Todavía no llegó ninguna lectura del GPS"; `NONE` con hora → "La última lectura llegó sin fix · hace N min". Descartados: "N lecturas descartadas hoy" (o "Ninguna…", "1 lectura…"). Los "hace N min" se recalculan cada 15 s, como la ficha. (27/11)
- F6: **`lastFixAt` vieja** (el collar simulado de la app manda 10/11/2024): se muestra tal cual ("±2,3 m · el 10/11/2024") con el aviso "⚠ Posición vieja: la última lectura es el 10/11/2024. La precisión es la de esa lectura." Es vieja con el mismo plazo de la ficha de F5 (`staleAfterMs` de los DPs en vivo: `max(2 × report_interval_s + 30 s, 60 s)`, o 5 min). El color sigue siendo el del nivel; lo viejo lo dice el aviso. Una `lastFixAt` más de 2 min en el futuro no dice "hace un momento": muestra "con hora dd/mm/aaaa hh:mm" y avisa que el reloj del collar puede estar mal. Una fecha inválida → "sin hora". (27/11)
- F6: **refresco de `/gps-quality`** (`useGpsQuality` en `src/app/mapa/useGpsQuality.ts`): al montar, cada 30 s (`GPS_QUALITY_REFRESH_MS`) y, como pide el §10 ("o cuando `useDeviceStatus` indica un cambio"), también cuando cambia el `ts` de la `location` en vivo, pero solo si el último pedido fue hace 15 s o más (`GPS_QUALITY_MIN_GAP_MS`, el mismo intervalo mínimo del caché de B8). Nunca hay dos pedidos en curso; al cambiar de mascota o salir se cancela. Si un refresco falla, se conservan los datos anteriores con "No se pudo actualizar (<title>)…" y se reintenta en el próximo; sin datos, se muestra el `ErrorMessage` (sin "Reintentar": se reintenta solo). `409 PET_HAS_NO_DEVICE` → "<mascota> ya no tiene collar". (27/11)
- F6: **`useDeviceStatus` una sola vez por collar.** Cada llamada abre su propia conexión SSE (leído en el SDK), y el indicador necesita la `location` en vivo (centro del círculo y aviso de cambio). Por eso `LiveStatus` ya no llama al hook: recibe su resultado (`live`). Lo llama `PetLive` (`src/app/mapa/PetLive.tsx`, con `key` = mascota, como antes la ficha), que se lo pasa a la ficha y al indicador. Con datos de prueba (`NEXT_PUBLIC_USE_MOCKS=true`), el indicador se muestra igual debajo del aviso "Mapa no disponible" (`GpsQualityOnly`, sin datos en vivo: plazo de 5 min). (27/11)
- F6: **círculo de precisión** con `zones` de `DeviceMap` (F5 confirmó que se puede). Centro = `lat`/`lon` de la `location` en vivo (`/gps-quality` no trae posición); radio = `accuracyM` redondeado a metros (mínimo 1); tooltip "Precisión ±X m"; sin `accuracyM` (`UNKNOWN`/`NONE`) o sin posición, sin círculo. Como **cada cambio de `zones` destruye y vuelve a crear el mapa** (vuelve al zoom 13 de Mar del Plata), `nextAccuracyZone` devuelve **el mismo objeto** salvo que el círculo cambie de verdad: el radio cambió al menos 2 m o un 25 % (`ZONE_MIN_RADIUS_CHANGE_M`, `ZONE_RADIUS_CHANGE_RATIO`), la posición se movió más de 20 m o más que el radio (`ZONE_MIN_MOVE_M`), o es otro collar. El estado vive en `MapScreen` (`useState` + `useMemo` → `[zone]` o la constante `NO_ZONES`), así un `setState` con el mismo objeto no vuelve a dibujar y el array no cambia. Al elegir otra mascota el círculo se borra enseguida (el del collar anterior estaría mal) y aparece el nuevo al llegar su `/gps-quality`: son dos rearmados del mapa, que igual se mueve. Verificado en la prueba: después del refresco de 30 s con la misma lectura, `DeviceMap` recibió el mismo array y solo hubo dos arrays distintos en toda la prueba (vacío → con círculo). **Límite aceptado:** con la mascota caminando, el círculo puede quedar hasta 20 m detrás del marcador antes de moverse (moverlo en cada lectura rearmaría el mapa cada pocos segundos). (27/11)
- F6: **pantalla "Recorrido"** en `/mascotas/[petId]/recorrido` (`page.tsx`, `TrackScreen.tsx`, `TrackMap.tsx`), con el botón "Recorrido" en "Mis mascotas" (solo mascotas con collar) y "Ver el recorrido de <mascota>" en `/mapa`, debajo de la lista. Se eligió una ruta por mascota (como `/collar`) en vez de una pantalla general con selector. Pide la mascota primero: sin collar → mensaje con "Vincular un collar" (sin pedir el recorrido); ajena o inexistente → el `404` sin "Reintentar"; `409 PET_HAS_NO_DEVICE` del recorrido → "ya no tiene collar"; un `400` sin "Reintentar"; otros errores (por ejemplo `502`) con "Reintentar" del mismo rango. (27/11)
- F6: **rango del recorrido.** Desplegable "Rango": "Última hora" (**la de entrada**: se pide sola al abrir), "Últimas 6 horas", "Últimas 24 horas", "Últimos 7 días" y "Elegir fechas" (dos `datetime-local` en la hora del navegador, que arrancan con la última hora). Los rangos relativos terminan en el momento de tocar "Ver recorrido". Las fechas elegidas se validan antes de pedir, con las reglas del backend (`to > from`, como mucho 7 días; 7 días justos vale), con el error debajo del campo. Desde 6 h (`TRACK_SLOW_RANGE_MS`) se avisa antes de pedir: "Un rango largo puede tardar: 24 horas tardan unos 9 segundos y 7 días, alrededor de un minuto." (tiempos de la decisión de B8). Mientras espera: "Buscando el recorrido…", el rango pedido, "Esperando hace N s" (cada 1 s, fuera de la zona `aria-live` para no leerlo cada segundo), el mismo aviso y "Cancelar" (corta el pedido con `AbortController` y dice "Se canceló la búsqueda"); el formulario queda deshabilitado. Salir de la pantalla también cancela. **No se cambió el backend.** (27/11)
- F6: **`includeFiltered=true` siempre.** El interruptor "Mostrar descartados" se resuelve en el navegador con lo que ya llegó, sin volver a pedir un rango que puede tardar un minuto. Costo: con 7 días viaja más JSON (B8 estimó ~5 MB con descartados). El resumen (`summary`) se muestra siempre: lecturas, válidas y cada motivo con su nombre ("Sin fix", "Baja calidad (HDOP alto)", "Salto imposible"). Si hubo `NO_FIX`, se aclara que esas lecturas no tienen posición y no se dibujan (B8 no las manda en `points`). Rango sin lecturas → "No hay posiciones en este rango" y no se muestra el mapa; con lecturas pero ninguna válida → se avisa que no hay línea. (27/11)
- F6: **mapa del recorrido con `leaflet` directo** (no `react-leaflet`): `DeviceMap` no acepta puntos propios. `leaflet` **1.9.4** quedó declarado en `frontend/package.json` (versión exacta, la misma que pide `@ovenbird/react`: `npm ls` muestra una sola copia, `deduped`) y `@types/leaflet` ^1.9.15 en `devDependencies`. Se carga con `import()` dentro del efecto, como el SDK (Leaflet usa `window`), y su CSS con `import 'leaflet/dist/leaflet.css'` en `TrackMap.tsx` (verificado en el build: ese CSS solo entra en la página del recorrido). Solo se dibujan datos de nuestro backend (`/gps-track`); los mosaicos son los de OpenStreetMap, como en el SDK. El mapa se crea una vez (canvas, `preferCanvas`, por los miles de puntos de 7 días); al cambiar los datos o el interruptor se vacía y redibuja una capa, sin rearmar el mapa, y se encuadra lo que se ve (`fitBounds`, zoom máx. 17; un solo punto → zoom 16). Línea azul con los válidos, inicio (verde) y fin (círculo con borde azul) con su hora en el tooltip; descartados como puntos grises con tooltip "<motivo> · dd/mm/aaaa hh:mm · ±X m". Debajo, una leyenda y, con el interruptor, la lista en texto de los descartados (hasta 50, "Y N más (se ven en el mapa)"), para no depender solo del mapa. Colores fijos en el código: Leaflet los pone como atributos, que no leen variables CSS. (27/11)
- F6: datos de prueba en `src/lib/mocks/gpsQuality.ts`: `GET /pets/{petId}/gps-quality` y `/gps-track` con las reglas y errores de B8 (`404 PET_NOT_FOUND`, `409 PET_HAS_NO_DEVICE`, `400 VALIDATION_ERROR` para fechas, `to <= from`, más de 7 días e `includeFiltered` distinto de `true`/`false`; `from` por defecto `to − 24 h`; `filteredSince` a las 00:00 de Argentina). Los puntos se generan, uno por minuto y siempre iguales para el mismo minuto, dando vueltas cerca de Mar del Plata: cada 97 min sin fix (no va en `points`, pero cuenta), cada 23 min HDOP 7,5 (`LOW_QUALITY`) y cada 37 min un salto de ~5 km (`JUMP`). Ya vienen clasificados (no se copió el clasificador de B7). (27/11)
- F6: pruebas: `src/lib/gpsQuality.test.ts` (llamadas, normalización, textos del indicador con `UNKNOWN`, `NONE`, `lastFixAt` de 2024, en el futuro e inválida, círculo que no cambia con cambios chicos y sí con los grandes, rangos, aviso de espera, descartados), `src/lib/mocks/gpsQuality.test.ts`, 5 casos nuevos en `src/app/mapa/map-flow.test.tsx` (indicador y círculo, el refresco de 30 s con timers falsos que no cambia `zones`, cambio de mascota, 2024 y `UNKNOWN` sin círculo, error de `/gps-quality` sin romper la ficha, y backend sin la variante con `variants: []` y con `404`) y `src/app/mascotas/[petId]/recorrido/track-flow.test.tsx` (abre con la última hora e `includeFiltered=true`, resumen, interruptor sin nuevo pedido, rango de 7 días con aviso, espera y "Cancelar", fechas inválidas sin pedir, sin lecturas, `502` con "Reintentar", `409`, mascota sin collar y ajena, "Recorrido" en "Mis mascotas" y backend sin la variante). Ahí `TrackMap` se simula; aparte, con una prueba temporal que se borró, se montó el `TrackMap` real con Leaflet en jsdom: crea el mapa una sola vez, dibuja la línea, los extremos y los descartados, y encuadra. 155 pruebas en total; `typecheck`, `lint` y `build` sin errores. `npm run dev`: `/mapa`, `/mascotas`, `/mascotas/abc/recorrido` y `/mascotas/abc/collar` → `200`. **Falta la prueba manual** con historial real y en un navegador (ver "Pendientes externos"). (27/11)
- F6: B9 (umbrales) sigue ⬜, así que no se hizo el formulario de umbrales. Si se hace B9, agregarlo (por ejemplo, en la pantalla del recorrido, que es donde se ve el efecto). (27/11) → **Hecho en B9** (ver más abajo).
- B9: `GET` y `PUT /pets/{petId}/gps-settings` en el módulo `gps-quality`: `GpsSettingsController` (tag Swagger `gps-quality` y `x-variant: gps-quality` en las dos rutas, con el mismo `VARIANT` que exporta `gps-quality.controller.ts`), `GpsSettingsService` y DTOs en `gps-settings.dto.ts`. **No hizo falta migración:** la tabla `GpsSettings` ya estaba en la primera (B1). `GpsSettingsService.forPet(petId)` devuelve los umbrales de la mascota o los del `.env` (leídos una vez al arrancar), y `GpsQualityService` ya no lee el `.env`: pide `forPet` en paralelo con Ovenbird en `/gps-quality` y en `/gps-track`. Mascota ajena o inexistente → `404 PET_NOT_FOUND` (`findOwnedPetOrThrow`). **Sin `409 PET_HAS_NO_DEVICE`:** los umbrales no necesitan collar ni consultan Ovenbird, aunque el documento lista ese `409` en "Errores comunes a todos" (§5). Se pueden fijar antes de vincular el collar. **Avisar al grupo.** (27/11)
- B9: **los umbrales nuevos se aplican a todo el recorrido** (responde a la decisión "B8 → B9"). Se eligió documentar la diferencia y no pasar a la opción B: con la opción A no se guarda ninguna clasificación, así que desde la consulta siguiente `/gps-track` (de cualquier rango, también el ya pasado) y `filteredCount` de `/gps-quality` usan los umbrales nuevos. **Contradice `docs/API_Calidad_GPS.md` §5.3** ("se aplica a las lecturas nuevas; las ya clasificadas no se recalculan"). Está explicado en la descripción de Swagger de las dos rutas ("**Se aplica a todo el recorrido**…", texto `APPLIES_TO_ALL` en `gps-settings.controller.ts`) y en el formulario. Para la demo es lo que se quiere mostrar: se cambia un umbral y cambia el recorrido. **Avisar al grupo.** (27/11)
- B9: **caché de `/gps-quality` revisado.** `DayLocationCache` guarda solo los puntos **crudos** de `location`; no guarda puntos clasificados ni un `filteredCount`. La clasificación se hace en cada consulta con los umbrales de la mascota, así que un cambio se ve en la consulta siguiente, **sin volver a pedir el historial** a Ovenbird (probado: dentro de los 15 s del caché, `filteredCount` pasa de 2 a 1 y a 4 al cambiar `maxHdop`, con un solo pedido de historial). No hizo falta tocar el caché. (27/11)
- B9: **`updatedAt` sin fila = `null`.** Sin fila, la mascota nunca cambió sus umbrales y valen los del `.env`: no hay una fecha verdadera para mostrar. Se descartaron la fecha de alta de la mascota y la hora de arranque del servidor (las dos dirían que algo cambió cuando no cambió nada). El ejemplo del §5.3 muestra un texto: `null` es una diferencia de tipo, documentada en Swagger (`nullable`). El frontend la usa para decir "Son los valores por defecto del servidor". **Avisar al grupo.** (27/11)
- B9: **`PUT` parcial.** Cambia solo los campos que vienen. La primera vez crea la fila (`upsert`) y el campo que no vino toma el valor actual del `.env`, que queda guardado en la fila: si después se cambia el `.env`, esa mascota conserva el valor que tenía (la tabla no admite `null`). Sin ningún campo (`{}`) no escribe nada y devuelve lo vigente (con `updatedAt: null` si no había fila). Validación: un solo validador por campo (`IsNumberBetween`), número JSON finito dentro del rango con los extremos incluidos (`maxHdop` 1–20, `maxSpeedKmh` 5–150; se aceptan decimales). `"4"` (texto), `null`, `true` o fuera de rango → `400 VALIDATION_ERROR` con **un** mensaje por campo ("maxHdop tiene que ser un número entre 1 y 20"); con `@IsNumber` + `@Min` + `@Max` salían hasta tres mensajes iguales. Como valida el `ValidationPipe`, un `400` sale antes que el `404`. Los valores del `.env` no se limitan a esos rangos (`env.validation.ts` solo pide que sean positivos): si alguien pone `GPS_MAX_HDOP=30`, `GET` lo devuelve tal cual. (27/11)
- B9 (frontend): **formulario de umbrales en la pantalla "Recorrido"** (`GpsSettingsPanel.tsx`, debajo del rango), porque es donde se ve el efecto. Solo existe con `useHasVariant('gps-quality')` (la pantalla entera depende de eso; la prueba de F6 sin la variante sigue verificando que no se llama a ninguna ruta `/gps-*`). Llamadas y lógica pura en `src/lib/gpsSettings.ts`; tipo `GpsSettings` en `types.ts`. Muestra "HDOP máximo 5 · Velocidad máxima 60 km/h" y "Son los valores por defecto del servidor" (`updatedAt: null`) o "Cambiados el dd/mm/aaaa hh:mm". "Cambiar umbrales" abre el formulario con el aviso "⚠ Se aplica a todo el recorrido, también al ya pasado…". Campos de texto con `inputMode="decimal"` (no `type="number"`), que aceptan coma o punto; validación en el navegador con los rangos del backend (vacío, no numérico o fuera de rango → error debajo del campo, con `aria-invalid`, y no se manda nada). El `PUT` manda los dos campos. Los `errors[]` de un `400` van a su campo (`splitServerErrors`, como en F2/F3); los de otros campos y los demás errores, en un `ErrorMessage` dentro del formulario. (27/11)
- B9 (frontend): **al guardar se vuelve a pedir el mismo rango** (las mismas `from`/`to` del último pedido, guardadas en `lastRange`, no "la última hora" del momento de guardar), así se compara lo mismo antes y después. Se anuncia "Umbrales guardados. Se vuelve a clasificar el recorrido del … al … con los valores nuevos." en una zona `role="status"`. Si el último pedido se había cancelado (o no hubo), no se pide nada y el aviso dice que se toque "Ver recorrido". Si el backend anuncia la variante pero responde `404` (que no sea `PET_NOT_FOUND`), `405` o `501` en `GET /gps-settings` (las rutas son opcionales en el §5.3), la sección dice que ese backend no permite cambiar los umbrales y el recorrido funciona igual. Otro error del `GET` → `ErrorMessage` con "Reintentar", solo en esa sección. (27/11)
- B9 (frontend): datos de prueba en `src/lib/mocks/gpsQuality.ts`: `GET`/`PUT /pets/{petId}/gps-settings` en memoria por mascota (`resetMockGpsSettings()`), con las reglas de B9 (defaults 5/60 con `updatedAt: null`, `PUT` parcial, sin collar, `400` con un mensaje por campo antes del `404`, ajena → `404 PET_NOT_FOUND`). El recorrido y `filteredCount` de prueba ahora clasifican con los umbrales guardados: `LOW_QUALITY` si el HDOP de la lectura (1 a 2,2; 7,5 las malas) supera el `maxHdop` de la mascota, así bajar a 2 descarta más y subir a 10 deja pasar las malas. El salto (~5 km en 1 min, unos 300 km/h) supera cualquier `maxSpeedKmh` permitido (máx. 150), así que siempre es `JUMP`. (27/11)
- B9: pruebas. Backend: `src/gps-quality/gps-settings.service.spec.ts` (lectura sin fila con los valores del `.env` y `updatedAt: null`, defaults 5/60, con fila, `404` ajena e inexistente, primera escritura con el valor del `.env` en el campo que falta, cambio parcial con `updatedAt` nuevo, `{}` sin escribir, cada mascota con lo suyo, validación de rangos con extremos, decimales, texto, `null` y booleano), 3 casos nuevos en `gps-quality.service.spec.ts` (el recorrido usa los umbrales de la mascota y los vuelve a aplicar a todo el rango; los de otra mascota no influyen; `filteredCount` cambia enseguida sin volver a pedir el historial) y en `test/gps-quality.http.spec.ts` (`401`, defaults, `PUT` → `GET` → `/gps-track` reclasificado, `400` con un error por campo, `404` ajena en `GET` y `PUT`, y en Swagger el tag, `x-variant`, `petId`, el aviso "Se aplica a todo el recorrido" y los rangos del cuerpo); fake nuevo `test/fakes/in-memory-gps-settings.prisma.ts`. 311 pruebas en total; `tsc`, `lint` y `build` sin errores. Frontend: `src/lib/gpsSettings.test.ts`, 3 casos en `src/lib/mocks/gpsQuality.test.ts` y 3 en `track-flow.test.tsx` (valores vigentes → validación en el navegador sin `PUT` → guardar → el mismo rango se vuelve a pedir y llegan más lecturas de baja calidad; errores del backend debajo de cada campo sin volver a pedir el recorrido; backend sin `/gps-settings`). 169 pruebas en total; `typecheck`, `lint` y `build` sin errores. **Prueba manual** contra el backend en marcha (`start:dev`, que tomó el código nuevo) y Postgres, con dos usuarios nuevos: `GET` sin fila → `{ maxHdop: 5, maxSpeedKmh: 60, updatedAt: null }`; `PUT { maxHdop: 3 }` y después `{ maxSpeedKmh: 45.5 }` → `3 / 45.5` con `updatedAt` nuevo cada vez; `GET` igual; `{ maxHdop: 21, maxSpeedKmh: "60" }` → `400` `application/problem+json` con un error en cada campo; `null` → `400`; mascota ajena → `404 PET_NOT_FOUND` en `GET` y `PUT`; sin token → `401`; `/api/docs-json` muestra las dos rutas con el tag, `x-variant` y la descripción. Los usuarios de prueba se borraron (con sus mascotas y umbrales). **No se vio en un navegador** ni con historial real (queda en el pendiente de B8/F6). (27/11)
- Datos de prueba de `/gps-track` más realistas (`frontend/src/lib/mocks/gpsQuality.ts`; no es un paso del plan, pedido por Laura). Antes los descartados caían sobre la misma línea y en el mapa no se distinguían. Ahora el perro da vueltas a una plaza (círculo de 250 m) caminando (~4,8 km/h) y con 8 min de carrera (~18 km/h) por hora; cada 23 min la lectura de HDOP 7,5 cae **20-50 m** fuera del camino y cada 37 min llega una lectura **extra**, 15 s después de la del minuto, **300-800 m** hacia afuera (72 a 192 km/h). La línea válida sigue continua porque el salto es una lectura de más, no reemplaza a la del minuto. Para que `maxSpeedKmh` también cambie el resultado, el mock **clasifica en orden como `classifyTrack`** (último punto válido, regla de los 10 min y 10 min de contexto antes de `from`), en vez de traer el motivo fijo: con los defaults se descartan todos los saltos (36 por día); con 150 km/h pasan los más cortos (quedan 10); bajando de ~18 km/h parte de las carreras pasa a ser `JUMP` (con 10 km/h, 172). Es una copia chica del clasificador (el frontend no puede importar el del backend). `mockReading(n)` se reemplazó por `mockReadings(from, to, settings)`; las pruebas de `src/lib/mocks/gpsQuality.test.ts` se ajustaron (total = 1441 + saltos; distancias al camino; el umbral de velocidad cambia la cantidad de saltos). No se tocaron pantallas ni backend. (27/11)
- `docs/API_Calidad_GPS.md` actualizado con lo implementado en B8 y B9 (no es un paso del plan, pedido por Laura). Solo lo que difería: §5 "Errores comunes": `409 PET_HAS_NO_DEVICE` no aplica a `/gps-settings`; §5.1 `lastFixAt` se devuelve tal como llega (solo una hora inválida o en 0 da `null`); §5.2 `includeFiltered` solo acepta `true`/`false` (otro valor → `400`, también en "Errores propios") y nota de los 10 min de contexto antes de `from` (y antes de `filteredSince`); §5.3 sin fila `updatedAt: null` y los umbrales nuevos **se aplican a todo el recorrido** (reemplaza "las ya clasificadas no se recalculan"); §9 el DTO de `includeFiltered` deja pasar cualquier otro valor sin convertir para que `@IsBoolean` dé `400`. Con esto quedan resueltos los "**Avisar al grupo**" de esas decisiones en lo que respecta al documento; falta avisarle al grupo. (27/11)
- Estética del frontend: **"¿Dónde está Patroclo?"** (no es un paso del plan, pedido por Laura). Nombre en `src/lib/brand.ts` (`APP_NAME`): encabezado (logo de texto con un pin con huella en SVG propio, `BrandMark` en `src/components/Icons.tsx`), `<title>` (plantilla `%s · ¿Dónde está Patroclo?` en el layout; login y registro pasan a `Ingresar` y `Crear cuenta`) y bienvenida arriba del login y del registro (`AuthBrand`). Ícono de la pestaña: `src/app/icon.svg` con el mismo logo; se borró `favicon.ico` (era el de la plantilla de Next; Safari no muestra favicons SVG). Tipografías con `next/font/google`: **Fredoka** (títulos) y **Nunito** (texto); el build las descarga (necesita red) y las sirve la app. (27/11)
- Estética: **colores.** Fondo crema `#fff7ec`, superficies blancas, radio 22 px (14 px en campos y avisos), sombras suaves. Marca coral `--brand` (`#d63d2e`, oscuro `#ff7d63` con texto oscuro) **solo** en logo, títulos `h1`, botón principal, mascota elegida en `/mapa` y el recuadro del código de emparejamiento. Los botones secundarios pasan a **neutros** (borde marrón, texto oscuro): antes eran del color principal y "Borrar" se parecía a "Editar". Pasteles (`--sky`, `--pink`, `--butter`, `--mint` y sus versiones `-soft`) solo decorativos: tarjeta y avatar de cada mascota (tono fijo por `id` con `toneFor`), círculos de íconos (`IconCircle`: huella, pin, recorrido, collar) en los títulos y estados vacíos, y fondos suaves (bienvenida, resumen del recorrido). Modo oscuro automático en marrones cálidos (`#1c1512` / `#2a201b`), no gris. (27/11)
- Estética: **colores con significado, separados de la marca.** Error y "precisión baja" en **frambuesa** (`--danger` `#a8133f`, oscuro `#ff9cb4`), más frío que el coral; tienen casi la misma luminosidad, así que además del tono se distinguen por la forma: los errores llevan fondo rosado, borde y un "!" en un círculo (CSS, `content: '!' / ''` para que el lector de pantalla no lo lea), los de campo un "!" delante, y nada con significado usa el botón píldora relleno salvo el "Borrar" del diálogo. Precisión: borde izquierdo de 8 px + etiqueta con punto, en verde `--ok`, amarillo (`--gps-medium` para el texto y `--gps-medium-dot` para el punto, con borde ámbar), frambuesa o gris `--neutral`. `badge-ok` (conectado, con collar, vinculado) deja de usar el color principal: verde con punto; `badge-bad` frambuesa con rombo; el resto gris. Avisos (posición vieja, espera larga, umbrales) en ámbar con borde y el ⚠ que ya tenían. Confirmaciones (`.notice`, también el estado de "Umbrales del filtro", que pasó de `field-hint` a `notice`) en verde con ✓. La línea y los descartados del recorrido siguen azul y gris: son colores de `TrackMap` adentro del mapa. (27/11)
- Estética: **contraste WCAG AA** calculado con un script (fórmula de luminancia relativa) para cada par en claro y oscuro: texto común, secundario, enlaces, títulos, errores, verde, ámbar y gris sobre sus fondos (incluidos los pasteles y los fondos de aviso) ≥ 4,5:1 (el más justo: amarillo de precisión media sobre su fondo, 4,76); texto de los botones coral y frambuesa ≥ 4,5:1; bordes de campos y botones secundarios (`--border-strong`) y el foco ≥ 3:1. Foco visible global (`:focus-visible`, 3 px del color del texto); como el mapa en vivo va en un marco con `overflow: hidden`, el foco se marca en el marco (`.map-frame:focus-within`). Se mantienen 44 px como mínimo (campos de 48 px), `aria-*` y los estados de carga, vacío y error. (27/11)
- Estética: **sin cambios de lógica ni de llamadas.** Cambios en JSX: logo y `aria-current` en el encabezado (con `usePathname`), `AuthBrand`, íconos en los `h1` de "Mis mascotas", "Mapa", "Collar de…" y "Recorrido de…" (`aria-hidden`: el nombre accesible del título no cambia), clase de tono y `pet-grid` (dos columnas desde 720 px) en las tarjetas, y un `<div className="map-frame">` alrededor de `DeviceMap` (el mapa del recorrido solo cambia por CSS en `.track-map`). Se agregó `frontend/.prettierrc`, igual al del backend (el frontend no tenía configuración, y con los valores por defecto Prettier pasaba todo a comillas dobles); se formatearon solo los archivos tocados, con el Prettier del backend (`../backend/node_modules/.bin/prettier`). Pruebas: `src/lib/brand.test.ts` (`toneFor`) y el encabezado en `auth-flow.test.tsx` (enlace con el nombre y `aria-current`). **Falta mirarlo en Chrome** (celular y escritorio, claro y oscuro). (27/11)
