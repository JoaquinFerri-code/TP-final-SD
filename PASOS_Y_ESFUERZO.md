# Pasos y nivel de esfuerzo · Backend y Frontend · Grupo 2

Guía rápida para Claude Code. El detalle de cada paso y su estado (⬜ 🔄 ✅) están en `PLAN.md`.

| Orden | Paso | Qué es | Depende de | Esfuerzo |
|:---:|:---:|---|---|:---:|
| — | 0 | Repositorio y estructura | — | ✅ hecho |
| 1 | B1 | Esqueleto NestJS (errores RFC 9457, Swagger, `/capabilities`, Prisma) | 0 | `high` |
| 2 | B2 | Autenticación (registro, login, `/auth/me`, JWT) | B1 | `high` |
| 3 | B3 | Mascotas (CRUD con paginación y aislamiento por usuario) | B2 | `high` |
| 4 | B4 | Integración con Ovenbird (SDK, adaptador, traducción de errores) | B1 | `high` |
| 5 | B5 | Dispositivos y vínculo (`/pairing-codes`, `/devices`, vincular y desvincular) | B3, B4 | `xhigh` |
| 6 | B6 | Token del mapa (`/embed-token`) | B5 | `high` |
| 7 | F1 | Esqueleto Next.js (cliente de API, SDK de React) | 0 | `medium` |
| 8 | F2 | Login, registro y lectura de `/capabilities` | F1, B2 | `high` |
| 9 | F3 | Pantallas de mascotas | F2, B3 | `high` |
| 10 | F4 | Emparejar y vincular collar | F3, B5 | `high` |
| 11 | F5 | Mapa en vivo y estado del dispositivo | F4, B6 | `high` |
| 12 | B7 | Clasificador de calidad (función pura + pruebas) | B1 | `xhigh` |
| 13 | B8 | Endpoints `/gps-quality` y `/gps-track` | B5, B7 | `xhigh` |
| 14 | F6 | Pantallas de calidad de GPS | F5, B8 | `high` |
| 15 | B9 | Umbrales configurables `/gps-settings` (opcional) | B8 | `high` |
| 16 | I1 | Pruebas de punta a punta y con otros grupos | B8, F6 | `high` |
| 17 | I2 | README y despliegue | I1 | `high` |

Hasta el **orden 11** es lo común obligatorio: con eso ya se puede probar con los otros grupos.

## Niveles de esfuerzo

| Nivel | Cuándo |
|---|---|
| `medium` | Tareas mecánicas: carpetas, configuración |
| `high` | Código normal con reglas claras |
| `xhigh` | Reglas delicadas (filtro de dispositivos, saltos, historial por partes) o un error que no aparece |
| `max` | Solo para depurar algo muy difícil |

Se cambia en Claude Code con `/effort`, por ejemplo `/effort xhigh`. No usar Ultracode.

## Cuándo hacer `/clear`

| Situación | Qué hacer |
|---|---|
| Terminó un paso (✅ y push hechos) | `/clear` y empezar el siguiente con el prompt de abajo |
| El paso falló o quedó a medias y seguís arreglándolo | **No** hacer `/clear`: Claude necesita recordar qué intentó |
| Un paso largo y Claude empieza a olvidarse cosas o repetir errores | `/compact` (resume la conversación sin perder el hilo) |
| Lo retomás otro día o en otra computadora | Prompt de abajo: Claude ve el paso en 🔄 con tu nombre y lo continúa |

## Antes del paso B4

Copiar a mano `backend/.env.example` como `backend/.env` y completar `OVENBIRD_CLIENT_ID`, `OVENBIRD_CLIENT_SECRET`, `DATABASE_URL` y `JWT_SECRET`. No pegar esos valores en el chat.

## Prompt para cada sesión

Reemplazar `[MI NOMBRE]`:

```
1. Hacé "git pull" en main para traer lo último.
2. Leé CLAUDE.md y PLAN.md completos.
3. Elegí UN paso para hacer:
   - Si ya hay un paso en 🔄 con mi nombre, seguí con ese.
   - Si no, el primero que esté ⬜ pendiente, en este orden, y que tenga todas sus dependencias en ✅:
     B1, B2, B3, B4, B5, B6, F1, F2, F3, F4, F5, B7, B8, F6, B9, I1, I2.
   - Si ninguno está disponible, decímelo y no hagas nada.
4. Si es un paso nuevo, reservalo antes de empezar: cambiá su estado a 🔄, poné "Responsable: [MI NOMBRE]",
   hacé commit y push solo de ese cambio en PLAN.md.
5. Leé los documentos que indica el "Leer antes" de ese paso y el código que ya existe y que el paso necesita.
6. Hacé ese paso y nada más, trabajando directo en main.
7. Al terminar, verificá el criterio "Listo cuando", marcá el paso como ✅ en PLAN.md,
   anotá en "Decisiones tomadas" lo que hayas decidido, hacé "git pull --rebase", commit y push,
   y mostrame un resumen. Si el pull trae conflictos, mostrámelos y no los resuelvas sin preguntarme.

Estoy en Windows: si npm falla por la política de PowerShell, usá npm.cmd.
```
