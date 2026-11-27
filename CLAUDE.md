# CLAUDE.md · TP final IoT · Grupo 2 (Calidad de GPS)

> **Leer `PLAN.md` antes de cada tarea.** Hacer solo el paso pedido, marcarlo como ✅ al terminar y anotar en "Decisiones tomadas" lo que se haya decidido.

## Reglas fijas

### 1.1 Documentos que mandan (en este orden)
1. `docs/ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`, **Parte II** (contrato REST común entre los 8 grupos).
2. `docs/API_Calidad_GPS.md` (endpoints y reglas de nuestra variante).
3. `PLAN.md`.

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
- Base de datos: `docker compose up -d` desde la raíz (usa el `.env` raíz; copiarlo de `.env.example`).
