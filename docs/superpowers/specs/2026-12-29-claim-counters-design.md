# Claim counters in the panel (C2-E7.4)

Approved on 2026-12-29.

**Intent:** an ARTS user sees how many claims are in each status, to know where the workload is.

**Approaches**
- **One small request per status, reading only its total (chosen):** exact and works with today's API. Costs 5 light
  requests each time a filter changes.
- Downloading every claim and counting in the browser: slow once there are many claims.
- Waiting for a counts endpoint: blocks the ticket. If it arrives, only `claimsService.countsByStatus` changes.

**Design**
- A row of cards between the filters and the table: Open, In review, Awaiting you, Settled, Closed.
- They follow the airline, date, type and search filters, so they match the list. The status filter is ignored:
  the cards are the breakdown by status.
- No claims: every card shows 0. Error: a message with "Try again" that does not block the table.
- ARTS only (`SUPER_ADMIN`): airline users neither see the cards nor request the totals.

**Pending from backend (acceptance criterion 2)**
Counts by agent and unassigned are not included: the API does not say which agent a claim is assigned to. Needed:
the assigned agent on each claim, and totals by agent and unassigned that accept the same filters.
