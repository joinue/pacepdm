# Taking a file out of the released state says why, and tells everyone who can see it

**Status:** active
**Decided:** 2026-12-16
**Applies to:** `src/lib/file-reopen.ts`, `src/lib/file-transition.ts`, `/api/files/[fileId]/transition`, `/api/files/[fileId]/start-revision`, `/api/files/bulk-transition`, `src/lib/approvals/completion.ts`

## The rule

1. **A reason is required** whenever a file leaves the released state
   (reopened for its next revision, or anything else) and whenever a file is
   made Obsolete. The route refuses without one.
2. **The act states its consequence first.** The confirmation is built from
   facts, not a generic "are you sure": "Reopens it for revision C, which
   starts at the first check-in. Rev B stays the released version on RVW-1001,
   and for suppliers (2 share links), until C is released. Until something is
   checked in, the reopen can be cancelled." The letter itself moves at that
   first check-in, not at the reopen: [`revisions.md`](revisions.md).
3. **The reason is recorded and announced.** It goes on the audit row, with
   the revision the file left and the one it started, so the file's History
   shows it. Everyone who can see the file's folder is notified, as they were
   when it was released: "{name} reopened {file}, released at Rev B, to start
   Rev C: {reason}".
4. **A workspace can require an ECO.** With "Released files can only be
   reopened from an ECO" on (`reopenRequiresEco`, off by default), the vault
   refuses a reopen and names the way: Start revision on the draft ECO that
   changes the file. That passes the ECO, whose number and title stand in for
   the reason. Making a file Obsolete is not covered by the setting.

## Why

A released drawing is what the shop and the suppliers build from. Reopening
one, or withdrawing it, ran the moment "Revise → WIP" or "Mark Obsolete" was
clicked: no confirmation, no reason, and one person told (the file's creator).
The seeded lifecycle has no way back from Obsolete. Nothing in the record said
why a released file had changed.

Self-service stays the default. A team that has not adopted ECOs still has to
be able to revise a drawing, so the ECO requirement is a setting a workspace
turns on, not a rule everyone gets.

## Three places, one module

A file changes state in three places, and all three apply this:

| Path                                      | When                                               |
| ----------------------------------------- | -------------------------------------------------- |
| `transitionFile` (lib/file-transition.ts) | The single-file route, and `/start-revision`       |
| `files/bulk-transition`                   | Many files at once; no approval-gated transitions  |
| `lib/approvals/completion.ts`             | The transition needed approval, applied days later |

The rules and the wording live in `src/lib/file-reopen.ts`, and each path has
tests for them. A rule applied to two of three paths is the most common defect
shape in this codebase ([`../plans/change-control.md`](../plans/change-control.md)
records the last time a reopen path was missed). **A fourth path means a
fourth caller of `file-reopen.ts`.**

The approval path cannot ask anyone anything: it runs when the last approver
approves. So the reason is asked when the approval is _requested_, and rides
to the engine on a line of its own in the request's description ("Reason: …"),
where the approvers read it too. `withReason` and `reasonFrom` are the two
ends of that.

## What it does not do

- It does not stop a reopen. Anyone who could reopen a released file still
  can, unless the workspace turned the ECO setting on.
- The setting fails open. If the tenant's settings cannot be read, the reopen
  goes ahead: it is a process preference, and a database blip should not stop
  an engineer starting a revision. Same reasoning as
  [`self-approval.md`](self-approval.md).
- Other bulk transitions still send no notifications. Only a reopen or an
  obsolete does, on every path.

## Related

- [`record-history.md`](record-history.md) — where the reason is read back.
- [`supplier-access.md`](supplier-access.md) — why "Rev B stays the released
  version for suppliers" is true while Rev C is in work.
