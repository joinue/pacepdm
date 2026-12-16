# Revisions: what a letter means, and when it moves

**Status:** proposed, waiting for the owner's answer to the four questions below
**Written:** 2026-12-16
**Applies to:** `src/lib/file-transition.ts`, `src/lib/vault-version-upload.ts`, `src/lib/eco-release-check.ts`, `implement_eco`, `src/lib/revision.ts`

Nothing here changes how the app behaves yet. Two parts of it do not need a
decision and are being built now: showing revision and version as two things
(plan item V3) and giving a starting revision on upload (V6). The rest waits
for the answers at the end.

## What is true today

- A file has a **revision** (a letter: A, B, C) and a **version** (a number
  that goes up at every check-in). The app shows them fused as "A.2" and
  nowhere says which is which.
- **A file's letter moves the moment a released file is reopened**, before
  anything about the file has changed. So a drawing released as Rev B and
  reopened says "Rev C" in its header while its bytes are still the ones
  released as B. The Versions tab, which keeps the letter each version was
  checked in under, calls the same version "Rev B".
- **A part has its own revision**, and only an ECO moves it. Releasing a
  part's drawing from the vault leaves the part where it was.
- **A part's first release by ECO has to move it to B.** Choosing A is
  refused, so no part is ever released at the revision it was created with.
- An ECO never changes a file's letter.
- Nothing can set or correct a file's letter. Every upload starts at A.
- Admin → Settings → **Revision Scheme** (letters or numbers) is saved and
  read by nothing.

## The model proposed

1. **Revision and version are two things, shown as two things.** "Rev B ·
   version 3": B is the released step, 3 is the check-in. _No decision needed;
   being built (V3)._

2. **A file's letter moves at the first check-in after a reopen, not at the
   reopen.** Until then the file reads "Rev B, reopened for Rev C" and still
   holds exactly what was released. A reopen with nothing checked in can be
   cancelled, which puts the file back to Released at B with no trace beyond
   its history.

   _Why:_ the letter should describe the content. Today a reopened, untouched
   file claims a revision that does not exist yet, and a reopen made by
   mistake cannot be undone: the only way back is to release "Rev C" with
   nothing in it.

3. **A part can be released at the revision it was created with.** A new part
   created at A and released by its first ECO is released as A.

   _Why:_ the first release of a new part is not a change to it. Today the
   first released revision of every part is B, and A never exists on paper,
   which every customer and supplier will ask about.

4. **A part and its documents may sit at different revisions**, and the part
   sheet shows them side by side instead of hiding the difference. A drawing
   can be corrected (a typo in a note, Rev B to C) without the part changing.

   _Why:_ forcing them to match means either revising parts that did not
   change, or blocking drawing corrections behind a part change. The cost is
   that "Rev B" alone is ambiguous, so the app always says which record it
   means.

5. **A starting revision can be given** when a file is uploaded or a part is
   created, for data that already exists at Rev D somewhere else. _No decision
   needed; being built (V6)._

6. **The Revision Scheme setting is removed** until someone needs numbers
   instead of letters. A setting that does nothing is worse than none: an
   admin who picks "Numeric" has been told something untrue.

## The four questions

Each has a recommended answer. "Yes to all four" is a complete answer.

| #   | Question                                                                                                                | Recommended                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | Should a file's letter move at the first check-in after a reopen (and a reopen with nothing checked in be cancellable)? | Yes. Today it moves at the reopen.                                   |
| 2   | Should a new part's first release keep the revision it was created with (released as A)?                                | Yes. Today the first release must be B.                              |
| 3   | May a part and its drawing sit at different revisions, shown side by side?                                              | Yes. This is what happens today; the question is whether to keep it. |
| 4   | Remove the Revision Scheme setting, rather than make numeric revisions work?                                            | Remove. Wiring numbers is a larger job nobody has asked for.         |

## What building it touches

If the answers are yes: the three ways a released file is reopened (the
vault, a bulk state change, and an approval completing), the check-in that
follows, the ECO release check and `implement_eco`, and one migration, pasted
by hand as usual. Files already reopened when it ships keep the letter they
have. Nothing already released changes.

A "no" to question 1 or 2 leaves that behaviour exactly as it is; the others
do not depend on it.
