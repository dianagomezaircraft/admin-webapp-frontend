# Filter claims by assigned agent (C2-E7.3)

Approved on 2026-12-29.

**Intent:** an ARTS user filters the claims inbox by agent, to see their own claims and the ones nobody owns.

**Approaches**
- **Filter in the backend, `GET /claims?assignedTo=<agent id | unassigned>` (chosen):** exact and works with paging. Needs a backend change.
- Downloading every claim and filtering in the browser: slow, and useless today because no assignment can be saved yet.

**Design**
- "Assigned to" column: agent name, "Unassigned", or "—" when the backend does not say.
- "All Agents" filter: Unassigned, then every agent by name. Inactive agents are marked, because they may have claims.
- Kept in the address as `?agent=<id>` or `?agent=unassigned`, and combined with the other filters.
- The status counters (KAN-48) follow it, so they match the list.
- If the answer has claims outside the filter, the backend ignored it: the page shows a notice instead of a wrong list.
- ARTS only (`SUPER_ADMIN`): airline users have no column or filter, and `?agent=` in the address is ignored.

**Pending from backend**
- Save the assignment and send it filled in `assignedTo: { id, name }` (C2-E7.2).
- Accept `assignedTo` in `GET /claims`. The name and the values are a proposal.
