# Claim conversation in the panel (KAN-43, C2-E7.1)

Approved on 2026-12-28.

**Intent:** an ARTS user reads the whole conversation of a claim (user and agent) in the claim detail, without
looking in their mailbox. Read-only, ARTS only (`SUPER_ADMIN`).

**Approaches**
- **Own component with its own request (chosen):** a failure or slow answer never blocks the rest of the claim.
- Loading messages together with the claim: one failure would block the whole page.
- Polling: the story only asks for a refresh.

**Design**
- `claimsService.getMessages(id)` calls `GET /claims/:id/messages` and returns the messages oldest first.
- `ClaimConversation` sits between Attachments and History: loading, empty, error with "Try again", and "Refresh".
  If a refresh fails, the messages already loaded stay on screen.
- Message text is plain text (never HTML).
- Airline users: the section is not rendered and the request is not made. The backend is the real enforcement.

**Pending from backend**
1. Delivery status: `ClaimMessage` has none. The UI reads a provisional `deliveryStatus` (`delivered` | `failed`).
   Any other value or no value shows nothing, so the panel never claims a delivery it does not know about.
2. `direction`: `inbound` is documented as the agent's email reply. `outbound` = airline user is an assumption.
3. Users cannot send messages yet, so the manual test "write in the app, see it in the panel" is pending.
