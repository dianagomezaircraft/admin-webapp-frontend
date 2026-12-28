# Cambio de estado de un claim con confirmación (diseño corto)

**Estado:** aprobado por el usuario el 2026-12-17. Depende de C1-E6.2.1.

## Intención
El usuario ARTS cambia el estado de un claim desde el detalle, con confirmación previa, sin duplicar eventos y sin pisar el cambio de otro usuario.

## Metas
- Sin confirmación no se envía ninguna petición. Cancelar no cambia nada.
- Doble clic en confirmar crea un solo evento.
- Un 409 informa del cambio ajeno y recarga el estado real.
- Tras el éxito se refrescan detalle e historial. La lista se recarga al volver a ella.

## No-metas
- Validación manual en Flutter (la hace el usuario con Postman/staging).
- Invalidar la lista sin navegar.

## Contexto (ya existe, commit ecf9ea1)
Selector, modal de confirmación, botón bloqueado mientras guarda y recarga del detalle en `app/dashboard/claims/[id]/page.tsx`.

## Brechas frente al Swagger (`PATCH /claims/:id/status`)
1. `expectedStatus` es obligatorio y no se envía.
2. El 409 trae `currentStatus` y hoy se trata como error genérico.
3. El selector ofrece los 5 estados. Transiciones permitidas: open→inReview; inReview→awaitingYou|settled|closed; awaitingYou→inReview|settled|closed; settled→closed; closed→ninguna.
4. Se envía `internal`, que ya no está en el contrato. La nota siempre es interna.
5. No hay pruebas de componente ni E2E del cambio de estado.

## Enfoques
- **A (elegido):** completar lo existente. Mapa de transiciones en `claims.logic.ts`, `expectedStatus` en el body, error tipado en el 409 y manejo en la página.
- B: reescribir el modal como componente aparte. Descartado: más archivos sin beneficio.
- C: `expectedStatus` solo del lado servidor. Descartado: el contrato lo exige del cliente.

## Diseño
- `claims.logic.ts`: `CLAIM_TRANSITIONS` y `allowedTransitions(status)`. `buildStatusUpdate` valida la transición y devuelve `{ status, expectedStatus, note }`.
- `claims.ts`: `updateStatus` lanza `StatusConflictError` (con `currentStatus`) en el 409.
- Página: el selector solo lista las transiciones permitidas y no se muestra si no hay ninguna (`closed`). En el 409 muestra "otro usuario ya cambió el estado a X", recarga el claim y cierra el modal. Un `useRef` evita el doble envío en el mismo tick.
- Pruebas: componente (confirmar, cancelar, doble clic, error de API, 409) y E2E de cambio de estado con verificación en el historial.

## Decisiones del implementador
Los nombres de los símbolos y dónde se ubican las pruebas quedan a criterio del implementador.
