# 🛰️ API: Variante 2, Calidad de GPS

**TP Final, Sistema IoT de seguimiento de mascotas**
**Grupo 2 (La Grasta)**
**Base:** `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`, Parte II (Backend ↔ Frontend, v1), y documentación de Ovenbird (SDK Node.js y React, Productos y puntos de datos)

---

## 1. 🎯 Qué tiene que resolver la API

| Objetivo de la consigna | Cómo lo resuelve la API |
|---|---|
| Indicar al usuario **qué tan exacta es la ubicación** | `GET /api/v1/pets/{petId}/gps-quality` |
| **Evitar que las lecturas malas distorsionen el recorrido** | `GET /api/v1/pets/{petId}/gps-track` |
| **Reconocer las lecturas imprecisas o incoherentes** | El backend clasifica cada lectura (sección 8). Los umbrales se configuran con `GET`/`PUT /api/v1/pets/{petId}/gps-settings` (opcional) |

---

## 2. 🔄 Flujo de comunicación: ¿quién le pide qué a quién?

Los endpoints de este documento **los expone nuestro backend y los llama nuestro frontend**. No son pedidos a la nube.

En el sistema hay **tres conversaciones distintas**:

```text
                     ① endpoints /api/v1/... (los definimos nosotros)
   ┌──────────────┐  ─────────────────────────────►  ┌──────────────┐
   │ 💻 Frontend  │                                   │ ⚙️ Backend   │
   │   Next.js    │  ◄─────────────────────────────  │   NestJS     │
   └──────────────┘            JSON                   └──────────────┘
          │                                                  │
          │ ③ @ovenbird/react                                │ ② @ovenbird/node
          │   (mapa y estado en vivo,                        │   (métodos del SDK,
          │    con el token de embebido)                     │    no URLs nuestras)
          ▼                                                  ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │                    ☁️ Ovenbird IoT Cloud                         │
   └─────────────────────────────────────────────────────────────────┘
```

### ① 💻 ➡️ ⚙️ Frontend → Backend (lo que diseñamos en este documento)

- El frontend hace, por ejemplo, `fetch(`${NEXT_PUBLIC_API_URL}/pets/p_123/gps-quality`)` con el token del usuario.
- El backend responde con la calidad **ya calculada**.
- Las rutas comunes las fija el estándar; las de la variante las definimos nosotros y las documentamos en Swagger.

### ② ⚙️ ➡️ ☁️ Backend → Nube

- El backend **no llama URLs a mano**: usa los métodos del SDK `@ovenbird/node` (`ob.devices.status`, `ob.devices.history`, `ob.events.subscribe`), que devuelven el DP `location` con `lat`, `lon`, `hdop` y `fix`.
- Con esas lecturas clasifica la calidad (sección 8) y arma la respuesta de ①.
- La consigna exige que el backend se comunique con la nube **solo mediante `@ovenbird/node`**.

### ③ 💻 ➡️ ☁️ Frontend → Nube (directo)

- Es **solo para el mapa y el estado en vivo**, con `<DeviceMap />` y `useDeviceStatus()`.
- Usa el token de corta duración que el frontend pide en `POST /api/v1/embed-token`.
- **No pasa por nuestro backend**, y el frontend nunca conoce el `clientSecret`.

### 🗺️ Ejemplo: el usuario abre la pantalla del mapa

| Paso | Quién | Qué pasa |
|:---:|---|---|
| 1️⃣ | 💻 → ⚙️ | Al iniciar sesión, el frontend pide `GET /api/v1/capabilities` y ve `"gps-quality"` |
| 2️⃣ | 💻 → ⚙️ | Pide `POST /api/v1/embed-token` (①) |
| 3️⃣ | 💻 → ☁️ | Con ese token, `<DeviceMap />` muestra el punto en vivo desde la nube (③) |
| 4️⃣ | 💻 → ⚙️ | Pide `GET /api/v1/pets/p_123/gps-quality` (①) |
| 5️⃣ | ⚙️ ↔ ☁️ | El backend lee la última `location` con el SDK (②), la clasifica y responde `{ accuracy: "HIGH", accuracyM: 3, ... }` |
| 6️⃣ | 💻 | El frontend dibuja el círculo de ±3 m sobre el punto del mapa 🎯 |

---

## 3. 📏 Convenciones globales (del estándar, obligatorias)

| Tema | Regla |
|---|---|
| Prefijo | `/api/v1` |
| Formato | `application/json`, propiedades en inglés y `camelCase` |
| IDs | Siempre `string` |
| Fechas | ISO 8601 en UTC (`2026-11-22T14:00:00Z`) |
| Autenticación | `Authorization: Bearer <accessToken>` |
| Paginación | `?page=1&limit=20` (`limit` 1..100) → `{ data: [...], meta: { page, limit, total } }` |
| Errores | RFC 9457, `Content-Type: application/problem+json` |
| Validación | `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true })` |
| Swagger | `/api/docs` y `/api/docs-json`. Nuestras rutas, marcadas con `x-variant: gps-quality` |
| Coordenadas | `lat` y `lon` |

### 3.1 ❌ Formato de error (RFC 9457)

```json
{
  "type": "https://api.grupo2.example/problems/pet-not-found",
  "title": "Mascota no encontrada",
  "status": 404,
  "detail": "No existe una mascota con ese ID para este usuario",
  "code": "PET_NOT_FOUND"
}
```

Con errores de validación se agrega `errors: [{ field, message }]`.

---

## 4. 🤝 Rutas comunes (iguales para los 8 grupos)

Se implementan exactamente como dice la sección 7 del estándar. No forman parte de la variante; se listan para tener el panorama completo.

| Módulo | Método y ruta | Auth |
|---|---|:---:|
| Auth | `POST /api/v1/auth/register` | Pública |
| Auth | `POST /api/v1/auth/login` | Pública |
| Auth | `GET /api/v1/auth/me` | Bearer |
| Mascotas | `GET /api/v1/pets` | Bearer |
| Mascotas | `POST /api/v1/pets` | Bearer |
| Mascotas | `GET /api/v1/pets/{petId}` | Bearer |
| Mascotas | `PATCH /api/v1/pets/{petId}` | Bearer |
| Mascotas | `DELETE /api/v1/pets/{petId}` | Bearer |
| Dispositivos | `POST /api/v1/pairing-codes` | Bearer |
| Dispositivos | `GET /api/v1/devices` | Bearer |
| Dispositivos | `PUT /api/v1/pets/{petId}/device` | Bearer |
| Dispositivos | `DELETE /api/v1/pets/{petId}/device` | Bearer |
| Mapa | `POST /api/v1/embed-token` | Bearer |
| Variantes | `GET /api/v1/capabilities` | Pública |

### 4.1 🏷️ `GET /api/v1/capabilities` en nuestro backend

```json
{ "apiVersion": "1", "variants": ["gps-quality"] }
```

Anuncia **solo** nuestra variante. Con esto:

| Combinación | Resultado |
|---|---|
| Frontend de otro grupo → nuestro backend | No conoce `gps-quality`: usa solo las rutas comunes y funciona normal |
| Nuestro frontend → backend de otro grupo | `variants` no incluye `gps-quality`: **ocultamos** las pantallas de calidad y operamos en modo base |
| Alguien llama a `/gps-quality` en otro backend | Recibe `404` (RFC 9457) |

**No hace falta agregar nada al estándar común** para que nuestras rutas funcionen: los demás no tienen que declararlas.

---

## 5. 🛰️ Endpoints de la variante

### 📋 Resumen

| Método y ruta | Auth | ¿Obligatorio? |
|---|:---:|---|
| `GET /api/v1/pets/{petId}/gps-quality` | Bearer | ✅ Sí |
| `GET /api/v1/pets/{petId}/gps-track` | Bearer | ✅ Sí |
| `GET /api/v1/pets/{petId}/gps-settings` | Bearer | ⚪ Opcional |
| `PUT /api/v1/pets/{petId}/gps-settings` | Bearer | ⚪ Opcional |

### ❌ Errores comunes a todos

| Status | `code` | Cuándo |
|:---:|---|---|
| `401` | `UNAUTHORIZED` | Falta el token o es inválido |
| `404` | `PET_NOT_FOUND` | La mascota no existe **o es de otro usuario** (nunca `403`, para no revelar que existe) |
| `409` | `PET_HAS_NO_DEVICE` | La mascota no tiene collar vinculado (no en `/gps-settings`: los umbrales no necesitan collar y se pueden fijar antes de vincularlo) |
| `502` / `503` | `OVENBIRD_UNAVAILABLE` | Ovenbird no responde (traducción de errores del SDK, sin exponer detalles) |

---

### 5.1 🎯 `GET /api/v1/pets/{petId}/gps-quality`

**Qué hace:** devuelve la calidad de la **última lectura** del GPS y cuántas lecturas se descartaron en el día.

**Para qué:** que el frontend muestre qué tan exacta es la ubicación: indicador (alta, media, baja), texto "±3 m · hace 1 min" y círculo de precisión en el mapa.

#### 📤 Request

| Parte | Valor |
|---|---|
| Path | `petId`: ID de la mascota |
| Headers | `Authorization: Bearer <accessToken>` |

#### 📥 Response `200 OK`

```json
{
  "petId": "p_123",
  "deviceId": "dev_0201",
  "accuracy": "HIGH",
  "accuracyM": 3,
  "hdop": 1.2,
  "fix": "3d",
  "lastFixAt": "2026-11-22T14:00:00Z",
  "filteredCount": 3,
  "filteredSince": "2026-11-22T03:00:00Z"
}
```

| Campo | Tipo | Qué es | Para qué |
|---|---|---|---|
| `petId` | `string` | ID de la mascota | Referencia |
| `deviceId` | `string` | ID del collar en Ovenbird | Referencia |
| `accuracy` | `"HIGH" \| "MEDIUM" \| "LOW" \| "UNKNOWN" \| "NONE"` | Nivel de calidad de la última lectura (sección 8.2) | Indicador simple para el usuario (verde, amarillo, rojo, gris) |
| `accuracyM` | `number \| null` | Precisión estimada en metros (`hdop × 2.5`) | Texto "±X m" y radio del círculo en el mapa |
| `hdop` | `number \| null` | HDOP de la última lectura | Detalle técnico; base de `accuracyM` |
| `fix` | `"none" \| "2d" \| "3d"` | Tipo de fix (mismos valores que el DP `location`) | Explicar por qué una lectura es de menor calidad |
| `lastFixAt` | `string` (ISO) \| `null` | Hora del fix de la última lectura (`LOCATION.ts`, que la unidad completa con el TLV `0x22`). Si llegó en `0`, se usa la hora en que la registró la plataforma. Se devuelve tal como llega, aunque sea muy vieja o esté en el futuro (no se reemplaza por otra hora); solo una hora inválida o en `0` da `null` | "Hace 2 minutos"; detectar posiciones viejas |
| `filteredCount` | `number` | Lecturas descartadas desde `filteredSince` | Mostrar que el filtro trabaja |
| `filteredSince` | `string` (ISO) | Inicio del día (hora argentina, expresado en UTC) | Que `filteredCount` tenga sentido |

> **¿Por qué no hay `satellites`?** El DP `location` de Ovenbird solo trae `lat`, `lon`, `hdop` y `fix`. Los satélites llegan del collar a la unidad y se usan ahí para filtrar, pero no suben a la nube, así que el backend no los tiene.

#### 🔍 Casos especiales

| Situación | `accuracy` | Resto |
|---|---|---|
| Todavía no llegó ninguna lectura | `NONE` | `fix: "none"`; `hdop`, `accuracyM` y `lastFixAt` en `null` |
| Última lectura sin fix | `NONE` | `fix: "none"`, `accuracyM: null` |
| Hay fix pero sin `hdop` (collar de otro grupo que no manda el TLV `0x20`) | `UNKNOWN` | `hdop` y `accuracyM` en `null` |

---

### 5.2 🗺️ `GET /api/v1/pets/{petId}/gps-track`

**Qué hace:** devuelve el recorrido en un rango de tiempo, **ya filtrado**, con la calidad de cada punto.

**Para qué:**
- Dibujar el recorrido **sin saltos ni lecturas malas** (objetivo principal de la variante).
- En la demo, con `includeFiltered=true`, mostrar en gris los puntos descartados y el motivo.

#### 📤 Request

| Parte | Campo | Tipo | Obligatorio | Default | Validación |
|---|---|---|:---:|---|---|
| Path | `petId` | `string` | Sí | — | — |
| Query | `from` | `string` (ISO) | No | Ahora − 24 h | Fecha ISO válida |
| Query | `to` | `string` (ISO) | No | Ahora | Fecha ISO válida, `to > from` |
| Query | `includeFiltered` | `boolean` | No | `false` | Solo `true` o `false`, en minúsculas; otro valor (vacío, `1`, `TRUE`, repetido) → `400` |

**Rango máximo: 7 días.**

```http
GET /api/v1/pets/p_123/gps-track?from=2026-11-22T10:00:00Z&to=2026-11-22T14:00:00Z&includeFiltered=true
```

#### 📥 Response `200 OK`

```json
{
  "petId": "p_123",
  "from": "2026-11-22T10:00:00Z",
  "to": "2026-11-22T14:00:00Z",
  "summary": {
    "totalPoints": 240,
    "validPoints": 236,
    "filteredByReason": { "NO_FIX": 1, "LOW_QUALITY": 2, "JUMP": 1 }
  },
  "points": [
    {
      "lat": -34.603722, "lon": -58.381592, "ts": "2026-11-22T10:00:00Z",
      "hdop": 1.2, "fix": "3d", "accuracyM": 3, "accuracy": "HIGH",
      "filtered": false
    },
    {
      "lat": -34.610200, "lon": -58.395000, "ts": "2026-11-22T10:01:00Z",
      "hdop": 1.4, "fix": "3d", "accuracyM": 3.5, "accuracy": "HIGH",
      "filtered": true, "reason": "JUMP"
    }
  ]
}
```

#### 📍 Campos de cada punto

| Campo | Tipo | Qué es | Para qué |
|---|---|---|---|
| `lat`, `lon` | `number` | Posición | Dibujar el punto |
| `ts` | `string` (ISO) | Hora de la lectura | Ordenar y calcular velocidades |
| `hdop` | `number \| null` | HDOP | Detalle técnico |
| `fix` | `"none" \| "2d" \| "3d"` | Tipo de fix | Detalle técnico |
| `accuracyM` | `number \| null` | Precisión en metros | Colorear la línea o dibujar círculos |
| `accuracy` | `"HIGH" \| "MEDIUM" \| "LOW" \| "UNKNOWN" \| "NONE"` | Nivel de calidad | Colorear el punto |
| `filtered` | `boolean` | Si fue descartado | Con `includeFiltered=false` siempre es `false` |
| `reason` | `"NO_FIX" \| "LOW_QUALITY" \| "JUMP"` | Motivo (solo si `filtered: true`) | Explicarlo en la demo |

#### 📊 Campos del resumen

| Campo | Tipo | Qué es |
|---|---|---|
| `from`, `to` | `string` (ISO) | Rango efectivamente consultado |
| `summary.totalPoints` | `number` | Lecturas en el rango |
| `summary.validPoints` | `number` | Lecturas que pasaron el filtro |
| `summary.filteredByReason` | `{ NO_FIX, LOW_QUALITY, JUMP }` | Descartes por motivo |

> El resumen cuenta todos los puntos, aunque `includeFiltered=false` no los devuelva.

> Para la regla `JUMP` (sección 8.3), el backend también lee los **10 minutos antes de `from`**, así el primer punto del rango tiene contra qué compararse. Esos puntos se clasifican, pero no se devuelven ni se cuentan en el resumen. Lo mismo para `filteredCount` de `/gps-quality`: se lee desde 10 min antes de `filteredSince`.

#### ❌ Errores propios

| Status | `code` | Cuándo |
|:---:|---|---|
| `400` | `VALIDATION_ERROR` | `from`/`to` inválidos, `to <= from`, rango > 7 días o `includeFiltered` distinto de `true`/`false` (con `errors[]`) |

---

### 5.3 ⚙️ `GET` / `PUT /api/v1/pets/{petId}/gps-settings` (opcional)

**Qué hace:** ver y cambiar los umbrales con los que el backend decide si una lectura es mala.

**Para qué:** ajustar el filtro sin tocar el código (requisito de **configurabilidad**) y, en la demo, cambiar un umbral en vivo y ver cómo cambia el recorrido.

#### 📥 `GET` → Response `200 OK`

```json
{ "maxHdop": 5, "maxSpeedKmh": 60, "updatedAt": "2026-11-22T12:00:00Z" }
```

Si la mascota nunca cambió sus umbrales (no hay fila), devuelve los defaults del servidor con `"updatedAt": null`.

#### 📤 `PUT` → Request

```json
{ "maxHdop": 4, "maxSpeedKmh": 50 }
```

| Campo | Tipo | Obligatorio | Rango | Default | Qué controla |
|---|---|:---:|---|---|---|
| `maxHdop` | `number` | No | 1 – 20 | `5` | Arriba de este HDOP: `LOW_QUALITY` |
| `maxSpeedKmh` | `number` | No | 5 – 150 | `60` | Si la velocidad implícita entre dos puntos lo supera: `JUMP` |

Response `200 OK`: la configuración actualizada. **Se aplica a todo el recorrido:** como no se guarda ninguna clasificación (opción A, sección 6), desde la consulta siguiente `/gps-track` (de cualquier rango, también el ya pasado) y `filteredCount` de `/gps-quality` se recalculan con los umbrales nuevos.

---

## 6. 📥 De dónde saca los datos el backend

```text
Collar ──LoRa──► Unidad ──BLE──► App ──HTTPS──► ☁️ Ovenbird ──@ovenbird/node──► ⚙️ Backend
 FLAGS.FIX,       (filtro      LOCATION:          DP location:                    (clasifica y
 FIX_AGE,          principal)  lat, lon, hdop,    { lat, lon, hdop, fix }          arma el
 TLV 0x20/0x21/0x22            fix, ts            + ts del reporte                 recorrido)
```

El catálogo de DPs de `ob.lora.unit` es **cerrado**: `location` admite solo `lat`, `lon`, `hdop` y `fix`. El backend no puede recibir otros datos de calidad.

Métodos del SDK `@ovenbird/node` que usa la variante:

| Método | Para qué |
|---|---|
| `devices.status(deviceId)` | Última `location` → `/gps-quality` |
| `devices.history(...)` | Serie de un DP; **requiere indicar el DP** (`location`) → opción A de `/gps-track` |
| `events.subscribe` | Reportes en vivo (reanuda con `Last-Event-ID`) → opción B de `/gps-track` |

Dos opciones para `/gps-track`:

| Opción | Cómo | Ventaja |
|---|---|---|
| **A. Historial de la plataforma** | `devices.history` con el DP `location`, y se clasifica al responder | No hay que guardar cada lectura |
| **B. Base de datos propia** | `events.subscribe`: cada `location` nueva se clasifica y se guarda | Conserva los datos más allá del período que guarda la plataforma (la documentación no dice cuánto es) |

Como `location` incluye `hdop` y `fix`, la opción A es viable y más simple. Hay que verificar con el dispositivo virtual qué devuelve exactamente `devices.history` y por cuánto tiempo.

### ⚠️ Datos que llegan y que no llegan al backend

| Dato | ¿Llega? | Motivo |
|---|:---:|---|
| `lat`, `lon`, `hdop`, `fix` | ✅ | DP `location` |
| Hora del fix | ✅ | `LOCATION.ts` en BLE, completado por la unidad con el TLV `0x22`. Si un collar no lo manda, llega `0` y se usa la hora de registro de la plataforma |
| Satélites | ❌ | Sin campo en BLE; se usa en la unidad |
| `FIX_AGE` | ❌ | Sin campo en BLE; la unidad no publica posiciones viejas |
| Velocidad del GPS | ❌ | Sin campo en BLE; el backend usa solo la velocidad calculada entre puntos |

Por eso el **filtro principal está en la unidad** (ver `Variante_Calidad_GPS.md`, sección 6.1): es la única que tiene todos los datos, y `<DeviceMap />` muestra lo que la unidad publica.

---

## 7. 🗄️ Modelo de datos sugerido (si se usa la opción B)

```ts
interface GpsReading {
  id: string;
  petId: string;
  deviceId: string;
  lat: number;
  lon: number;
  hdop: number | null;
  fix: 'none' | '2d' | '3d';
  ts: Date;
  accuracyM: number | null;
  accuracy: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN' | 'NONE';
  filtered: boolean;
  reason: 'NO_FIX' | 'LOW_QUALITY' | 'JUMP' | null;
}

interface GpsSettings {          // solo si se implementa gps-settings
  petId: string;
  maxHdop: number;               // default 5
  maxSpeedKmh: number;           // default 60
  updatedAt: Date;
}
```

Índice recomendado: `(petId, ts)`.

---

## 8. 🧮 Cómo se clasifica cada lectura

### 8.1 📏 Precisión en metros

```text
accuracyM = hdop × 2.5
```

2,5 m es el error típico del NEO-6M. Se redondea a un decimal.

### 8.2 🚦 Nivel de calidad (`accuracy`)

| Condición | Nivel |
|---|---|
| `fix = "none"` | `NONE` |
| Hay fix pero `hdop = null` | `UNKNOWN` |
| `hdop ≤ 2` (≤ 5 m) | `HIGH` |
| `2 < hdop ≤ 5` (5 – 12,5 m) | `MEDIUM` |
| `hdop > 5` (> 12,5 m) | `LOW` |
| Si `fix = "2d"` | Se baja un nivel (`HIGH` → `MEDIUM`, `MEDIUM` → `LOW`) |

### 8.3 🧹 Filtro (orden de evaluación)

Se corta en la primera regla que se cumple:

| # | Regla | `reason` |
|:---:|---|---|
| 1 | `fix = "none"` o lat/lon fuera de rango (lat ∉ [−90, 90], lon ∉ [−180, 180]) | `NO_FIX` |
| 2 | `hdop > maxHdop` | `LOW_QUALITY` |
| 3 | Velocidad implícita respecto del **último punto válido** > `maxSpeedKmh` | `JUMP` |
| — | Ninguna | Válido |

- **Velocidad implícita** = distancia (Haversine) ÷ tiempo entre los `ts`.
- Se compara contra el último punto **válido**: si se comparara con un salto, el punto correcto siguiente también parecería un salto.
- Si pasaron más de 10 minutos desde el último válido, la regla 3 no se aplica (el perro pudo moverse de verdad mientras no había señal).
- Con `hdop = null` (`UNKNOWN`), la regla 2 no se aplica: no se descarta por falta de dato.

---

## 9. 🧾 DTOs (`class-validator`)

```ts
export class GpsTrackQueryDto {
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  // Solo "true" o "false": otro valor queda sin convertir y @IsBoolean da 400
  // (no se toma como false, que escondería los descartados sin avisar).
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  includeFiltered?: boolean = false;
}

export class UpdateGpsSettingsDto {
  @IsOptional() @IsNumber() @Min(1) @Max(20) maxHdop?: number;
  @IsOptional() @IsNumber() @Min(5) @Max(150) maxSpeedKmh?: number;
}
```

"`to > from`" y "rango ≤ 7 días" se validan en el servicio, porque dependen de dos campos.

---

## 10. 🖥️ Cómo lo usa el frontend

| Pantalla | Fuente | Qué muestra |
|---|---|---|
| 🗺️ Mapa en vivo | `<DeviceMap />` + `GET /gps-quality` | Punto en vivo + círculo de radio `accuracyM` + indicador de nivel con "±X m · hace N min" |
| 🧭 Recorrido | `GET /gps-track` | Línea con los puntos válidos; interruptor "mostrar descartados" en gris con su motivo |
| ⚙️ Configuración (opcional) | `GET`/`PUT /gps-settings` | Formulario con los dos umbrales |

**Qué ya resuelve el SDK de React y qué no:**
- `<DeviceMap />` **omite solo** las posiciones con `fix: none`. No filtra por HDOP ni detecta saltos: eso lo resuelven la unidad (en vivo) y el backend (recorrido).
- `useDeviceHistory` devuelve la serie **cruda** de un DP. Para el recorrido filtrado se usa `/gps-track` de nuestro backend, no ese hook.

**Reglas:**
- Al iniciar sesión se lee `GET /api/v1/capabilities`. Las pantallas de calidad de GPS **se muestran solo si `variants` incluye `"gps-quality"`**. Si `/capabilities` da `404`, se asume `variants = []`.
- La URL del backend sale de `NEXT_PUBLIC_API_URL`, así se puede apuntar al backend de otro grupo cambiando solo el `.env.local`.
- `/gps-quality` se refresca cada 30 s, o cuando `useDeviceStatus()` indica un cambio.

---

## 11. 📝 Para plantear en el estándar común

No hay cambios **obligatorios**: las rutas de variante no requieren que los demás hagan nada. Pero conviene:

1. **Corregir la fila del Grupo 2:** dice "Calidad de señal y GPS" e incluye RSSI, SNR y un panel de enlace LoRa. La consigna asigna "**Calidad de GPS**". Además, la característica `STATUS` del perfil BLE obliga a **todas** las unidades a mandar `link_rssi_dbm` y `link_snr_db`, así que esa parte es común, no de nuestra variante.
2. **Listar nuestras rutas** en la fila del Grupo 2 (`gps-quality`, `gps-track` y, si se hace, `gps-settings`), como hizo el Grupo 7 con las suyas. Es informativo.
