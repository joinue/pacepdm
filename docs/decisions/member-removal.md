# A member is never deleted

**Status:** active
**Decided:** 2026-12-17
**Applies to:** `DELETE /api/users/[userId]`, `POST /api/users/invite`, `tenant_users`, every foreign key that records who did something

## The rule

Removing someone from a workspace keeps their `tenant_users` row. It is
deactivated, stamped `removedAt` and `removedById`, taken out of approval
groups, and hidden from the Users page. Inviting the same address again revives
that row, so what they did before is still attributed to them.

The one exception is a pending invitation: nobody has signed in on it, so
revoking it deletes the row.

## Why

The row is what the audit log, approval decisions and history, ECO authors and
implementers, releases and uploaded versions point at. Migration 035 made those
foreign keys `ON DELETE SET NULL` so that a delete would go through, and every
removal then erased the person from the record: their audit entries read as
"System" and their approvals had no signer (AUD-003 AUD-1). In a system whose
point is to show who released what and who approved it, that is the record
being falsified by a routine admin action. By the time it was fixed, two
removals had cost 14 audit rows, 7 approval history rows and 2 approval
requests their actor, unrecoverably.

## How it is enforced

- **Migration 091** recreates those eight foreign keys as `NO ACTION`, so a
  delete of a member with history is refused by the database rather than
  quietly erasing them. `NO ACTION` rather than `RESTRICT` so deleting a whole
  tenant, which cascades to both sides, still works.
- **`audit_logs` carries `actorName` and `actorEmail`**, stamped by a trigger on
  insert, including for rows written inside database functions. The audit log
  reader falls back to them if the member row is ever missing.
- A removed member is inactive, so sign-in (which only resolves active rows)
  and SSO provisioning (which finds the existing row by account or email) both
  keep them out. That is why removal no longer refuses people on an SSO domain.

## Consequences for later work

- A new column that records **who did something** references `tenant_users`
  without `ON DELETE SET NULL`. Use the default (`NO ACTION`).
- **A list of the workspace's people filters `removedAt is null`** where a
  deactivated person would still be listed (the Users page). Lists that already
  filter `isActive` need nothing more.
- Do not add a code path that deletes from `tenant_users` other than revoking
  a pending invitation. If a person's data must be erased (a privacy request,
  say), that is a separate decision about anonymising the row, not deleting it.
- A role a removed member held cannot be deleted: their row still holds it.
