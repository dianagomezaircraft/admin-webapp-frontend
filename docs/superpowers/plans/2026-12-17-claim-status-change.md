# Cambio de estado de un claim con confirmación: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar el cambio de estado ARTS en el detalle del claim según el Swagger actual: `expectedStatus`, transiciones permitidas, manejo del 409 y pruebas.

**Architecture:** Lógica pura en `lib/claims.logic.ts` (transiciones, body). El servicio `lib/claims.ts` traduce el 409 a `StatusConflictError`. La página `app/dashboard/claims/[id]/page.tsx` ya tiene selector y modal; se ajusta para filtrar opciones, bloquear el doble envío y reaccionar al conflicto.

**Tech Stack:** Next.js (app router), React, TypeScript, Vitest + Testing Library (jsdom), Playwright con API mockeada.

**Spec:** `docs/superpowers/specs/2026-12-17-claim-status-change-design.md`

## Global Constraints

- Responder y escribir textos de UI como el resto del módulo (la UI de claims está en inglés).
- `PATCH /claims/:id/status` recibe `{ status, expectedStatus, note }`. `note` es opcional, máximo 2000 caracteres (`INTERNAL_NOTE_MAX`), siempre interna. No se envía `internal`.
- Transiciones: open→inReview; inReview→awaitingYou|settled|closed; awaitingYou→inReview|settled|closed; settled→closed; closed→ninguna.
- 409: el backend devuelve el estado real en `currentStatus`.
- Solo `SUPER_ADMIN` cambia el estado (`canChangeClaimStatus`). No hay dependencias nuevas.

## Review Focus

- Un claim en `closed` no muestra selector.
- Un estado desconocido que llega del backend no rompe el selector ni ofrece transiciones.
- Un 409 sin `currentStatus` en el cuerpo igual recarga el claim.
- Un error de red, que no es 409, deja el modal abierto con el mensaje de error y no cambia el estado.
- Cancelar con Escape no envía nada.

---

### Task 1: Lógica de transiciones y body con `expectedStatus`

**Files:**
- Modify: `lib/claims.logic.ts` (`buildStatusUpdate`, junto a `canChangeClaimStatus`)
- Modify: `lib/claims.config.ts` (agregar `CLAIM_TRANSITIONS`)
- Test: `lib/claims.logic.test.ts` (bloque `buildStatusUpdate`, ~líneas 145-166)

**Interfaces:**
- Produces: `CLAIM_TRANSITIONS: Record<string, readonly string[]>` en config. `allowedTransitions(status: string): readonly string[]` (devuelve `[]` si el estado es desconocido). `buildStatusUpdate(currentStatus, status, note)` devuelve `{ ok: true; body: { status: string; expectedStatus: string; note: string | null } } | { ok: false; error: string }`.

- [ ] **Step 1: Actualizar los tests de `buildStatusUpdate` y agregar los de transiciones**
  - `allowedTransitions('open')` → `['inReview']`; `('closed')` → `[]`; `('algo-raro')` → `[]`.
  - `buildStatusUpdate('open','inReview','  check logs  ')` → `{ ok: true, body: { status: 'inReview', expectedStatus: 'open', note: 'check logs' } }`.
  - Con nota vacía: `note: null`. No existe la clave `internal`.
  - `buildStatusUpdate('open','closed','x')` → `ok: false` (transición no permitida).
  - Se conservan los casos existentes: estado vacío, igual al actual y nota de 2001 caracteres rechazada. Los casos válidos pasan a usar transiciones permitidas, p. ej. `('inReview','closed', 'x'.repeat(2000))`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/claims.logic.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `CLAIM_TRANSITIONS` en `claims.config.ts`, `allowedTransitions` en `claims.logic.ts` y ajustar `buildStatusUpdate` (rechaza con `'This status change is not allowed'`).
- [ ] **Step 4: Ejecutar** el mismo comando. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(claims): allowed status transitions and expectedStatus in the update body`

### Task 2: Servicio con `StatusConflictError`

**Files:**
- Modify: `lib/claims.ts` (`updateStatus`; nueva clase exportada)
- Test: `lib/claims.test.ts` (bloque `claimsService.updateStatus`, líneas 11-39)

**Interfaces:**
- Consumes: Task 1, forma del body `{ status, expectedStatus, note }`.
- Produces: `class StatusConflictError extends Error { currentStatus: string | null }`. `claimsService.updateStatus(id, body: { status: string; expectedStatus: string; note: string | null })`.

- [ ] **Step 1: Actualizar los tests.** El body de ejemplo pasa a `{ status: 'closed', expectedStatus: 'inReview', note: null }`; el test de nota usa `note: 'check engine logs'`. Agregar:
  - `409` con `json: { message: 'Conflict', currentStatus: 'settled' }` → rechaza con `StatusConflictError` y `currentStatus === 'settled'`.
  - `409` con cuerpo no JSON (`json` rechaza) → `StatusConflictError` con `currentStatus === null`.
  - Un `500` sigue lanzando `Error` normal que no es `StatusConflictError`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/claims.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** En `updateStatus`, si `response.status === 409`, leer el JSON con `.catch(() => ({}))` y lanzar `StatusConflictError` con `body.currentStatus ?? body.data?.currentStatus ?? null`. El resto igual.
- [ ] **Step 4: Ejecutar** el mismo comando. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(claims): surface 409 status conflicts as StatusConflictError`

### Task 3: Página: selector filtrado, doble clic y conflicto

**Files:**
- Modify: `app/dashboard/claims/[id]/page.tsx`
- Test: `app/dashboard/claims/[id]/page.test.tsx` (nuevo, `// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: `allowedTransitions`, `buildStatusUpdate` (Task 1); `StatusConflictError`, `claimsService.updateStatus/getById` (Task 2).

- [ ] **Step 1: Escribir los tests de componente.** Se mockean `next/navigation` (`useParams` → `{ id: 'c1' }`, `notFound`), `@/lib/auth` (`authService.getUser` → `{ role: 'SUPER_ADMIN' }`) y `@/lib/claims` (conservando `StatusConflictError` real con `vi.importActual`). Claim base: `status: 'open'`, `events: []`. Casos:
  1. `confirmar`: elegir "In review" abre el modal con "Open" y "In review". Antes de confirmar `updateStatus` no se llamó. Al confirmar se llama una vez con `('c1', { status: 'inReview', expectedStatus: 'open', note: null })`, y `getById` se vuelve a llamar. El badge pasa a "In review".
  2. `cancelar`: abrir el modal y pulsar Cancel. `updateStatus` no se llamó, el modal se cierra y el selector sigue en "Open". Repetir con la tecla Escape.
  3. `doble clic`: `updateStatus` devuelve una promesa pendiente. Dos `fireEvent.click` sobre "Confirm change" llaman a `updateStatus` una sola vez, y el botón queda deshabilitado mientras dura la petición.
  4. `error de API`: `updateStatus` rechaza con `Error`. El modal sigue abierto con `role="alert"` y el estado sigue siendo "Open".
  5. `conflicto 409`: `updateStatus` rechaza con `new StatusConflictError('c', 'settled')`; `getById` devuelve el claim en `settled`. Se muestra un aviso con "settled", se recarga el claim, el modal se cierra y el badge dice "Settled".
  6. `closed`: con el claim en `closed` no existe el combobox "Status".
  7. `opciones`: con `open` el selector contiene solo "Open" y "In review".
- [ ] **Step 2: Ejecutar** `npx vitest run "app/dashboard/claims/[id]/page.test.tsx"`. Esperado: FAIL.
- [ ] **Step 3: Implementar en la página:**
  - Las opciones del `<select>` son el estado actual más `allowedTransitions(claim.status)` (con `statusLabel`). Si `allowedTransitions` está vacío, no se renderiza el selector.
  - Doble envío: un `useRef<boolean>` (`submitting`) se marca antes del primer `await` y se libera en `finally`. Se mantiene `saving` para la UI.
  - `catch`: si `err instanceof StatusConflictError`, cerrar el modal, mostrar un aviso `role="alert"` ("Another user already changed this claim to {estado}. Showing the current status.") y recargar con `getById`. Si el reload falla, activar `refreshWarning`. Cualquier otro error mantiene el comportamiento actual (modal abierto con mensaje).
  - Reemplazar la llamada a `updateStatus` con el body de Task 1.
- [ ] **Step 4: Ejecutar** el mismo comando. Esperado: PASS. Luego `npx vitest run` completo y `npx tsc --noEmit`. Esperado: sin errores.
- [ ] **Step 5: Commit** `feat(claims): status change guards, conflict handling and component tests`

### Task 4: E2E de cambio de estado e historial

**Files:**
- Create: `e2e/claim-status-change.spec.ts` (mismo patrón de mock que `e2e/claim-deep-link.spec.ts`)

**Interfaces:**
- Consumes: la UI de Task 3.

- [ ] **Step 1: Escribir el test** `ARTS changes status and the history shows it`. El mock de API guarda el estado en memoria: `GET /claims/ARTS-000001` devuelve el claim con sus eventos; `PATCH /claims/<id>/status` verifica que el body sea `{ status: 'inReview', expectedStatus: 'open', note: null }`, cambia el estado, agrega un evento `{ status: 'inReview', title: 'Status changed', internal: false }` y responde `{ success: true, data: { status: 'inReview' } }`. Flujo: login, abrir el detalle, elegir "In review", confirmar. Se espera el badge "In review" y la entrada de historial con "In review".
- [ ] **Step 2: Ejecutar** `npx playwright test e2e/claim-status-change.spec.ts`. Esperado: PASS (la UI ya está lista tras Task 3).
- [ ] **Step 3: Commit** `test(e2e): claim status change shows up in the history`

## Auto-revisión

- Cobertura del spec: transiciones y `expectedStatus` (Task 1), 409 (Task 2 y 3), selector filtrado y `closed` (Task 3), doble clic, cancelar, error de API (Task 3), E2E (Task 4). La prueba manual en Flutter queda para el usuario.
- Consistencia de tipos: `buildStatusUpdate` produce el body que `updateStatus` consume y que el E2E verifica.
