# What an ECO item does: release it, make it obsolete, or change its details

**Status:** active
**Decided:** 2026-12-16
**Applies to:** `eco_items`, `implement_eco` (migration 083), `src/lib/eco-release-check.ts`, `src/lib/eco-part-changes.ts`, `src/lib/eco-capabilities.ts`, `/api/ecos/[ecoId]/items`, `src/lib/status-flows.ts`

## The rules

1. **An item's change type is acted on.** Add and Modify release the item, as
   before. **Remove makes it Obsolete instead**, when the ECO is released:

   | Item | Remove does                                                   | Refused when               |
   | ---- | ------------------------------------------------------------- | -------------------------- |
   | Part | State becomes Obsolete. Its revision does not move.           | Never                      |
   | File | State becomes Obsolete, and it is frozen as a released one is | It is checked out          |
   | BOM  | Released becomes Obsolete                                     | It has never been released |

2. **A part item carries the design fields it changes.** Name, description,
   category, material, weight, weight unit and unit: the new values sit on
   the item (`eco_items.proposedChanges`), are approved with the ECO, and are
   applied to the part when it is released, with its next revision.

3. **A submitted ECO is decided where it stands when no workflow governs.**
   `SUBMITTED` may go straight to `APPROVED`. "Begin Review" is offered only
   where a workflow is assigned, which may start on that step.

## Why Remove makes obsolete

The choice was stored and never read: a part put on an ECO as "Remove" was
released like any other, at its next revision. There was also no way to make
a part obsolete at all, because a part's state is set only by `implement_eco`
([`revisions.md`](revisions.md), `part-lock.ts`). Withdrawing a part is a
change to the released record, so it goes through the same door as releasing
one: an ECO, approved, then implemented.

- **A removed part's linked files are left alone.** A drawing can document
  other parts. To withdraw a drawing, add it to the ECO as an item of its own.
- **A removed part is not a release**, so the release check asks for no
  revision, and the part keeps the one it has.
- **The people who made BOMs that still carry the part are told**
  (`bomCreatorsToTell`), as they are when a part on their BOM gets a new
  revision. The BOM is not changed for them: taking the part out is a
  revision of the BOM, and theirs to raise.
- **A BOM that was never released cannot be removed by ECO.** It has nothing
  to withdraw. Delete the draft.

## Why the item carries the field changes

A released part's design fields are locked for everyone but an admin: they
are what a release recorded and a supplier was sent. The refusal said "raise
an ECO", and an ECO had nowhere to put the change, so the only way to correct
a released part's material was an admin editing it by hand, with no approval
behind it and no ECO in its history.

- **The new values are on the item, not on the part**, until the ECO is
  released. Editing the part early would change the released record before
  anyone approved it.
- **They can be edited only while the ECO is a draft.** After submission they
  are what is being approved.
- **Only what differs from the part is stored**, so an item that changes
  nothing stores nothing and does not read as a change.
- **Not the part number.** It is the part's identity, and every link made by
  number would break. Not revision or state either: the release sets those.
- **The history says what changed**, old value to new, on the part's
  `part.eco_released` row.

`implement_eco` reads only those seven keys, whatever the column holds, and
`readPartChanges` reads it the same way in the app. Add a field in both or in
neither.

## Why the app asks the database first

Migrations are pasted by hand, so the app can be a step ahead of the function
it calls. `implement_eco_capabilities()` says what the live function does
(`removeMakesObsolete`, `itemCarriesChanges`, and 081's
`firstReleaseKeepsRevision`). Until it answers:

- an item cannot be added as Remove, and an ECO that already has one cannot be
  submitted or released: the function would release the item, the opposite of
  what was asked;
- field changes are not offered, and the `proposedChanges` column is never
  named in a query, because it does not exist yet.

A new rule in `implement_eco` gets a key there, and the app offers it only
when the key answers.

## Why Begin Review went

Without a workflow, an ECO is decided by someone holding "Approve ECOs"
pressing Approve. Between Submit and Approve sat "Begin Review", a click
anyone could make, usually the author, that decided nothing: approvers are
told when the ECO is submitted, and the ECO was already waiting on them.
`IN_REVIEW` stays as a status, for a workflow assigned to that step and for
ECOs already in it.
