# Revisions: what a letter means, and when it moves

**Status:** active
**Decided:** 2026-12-16. The owner delegated the four questions: "make the four decisions how an engineer would make them". They are answered below, with the reasoning.
**Applies to:** `src/lib/file-revision.ts`, `src/lib/revision.ts`, `src/lib/file-transition.ts`, `src/lib/vault-version-upload.ts`, `src/lib/eco-release-check.ts`, `src/lib/eco-capabilities.ts`, `implement_eco` (migration 081), `/api/files/[fileId]/cancel-revision`, `/api/files/[fileId]/revision`

## The rules

1. **Revision and version are two things, written as two things.** A
   **version** is every check-in of a file (1, 2, 3). A **revision** is a
   released step (A, B, C). "Rev B · v3" in a list, "Rev B (version 3)" in a
   sentence, never "B.3" (`src/lib/revision-label.ts`).

2. **A file's letter moves at the first check-in after a release, not at the
   reopen.** A file released as Rev B and reopened is still Rev B, "reopened
   for Rev C", until a new version is checked in. That check-in is the first
   version of Rev C. A reopen with nothing checked in can be **cancelled**,
   which puts the file back to Released at B, on the date it was released.

3. **A part that has never been released is released at the revision it was
   created with.** A new part at Rev A is released by its first ECO as Rev A.
   Once released, a part has to move to a later revision each time.

4. **A part and its documents may sit at different revisions.** The part
   sheet shows the part's revision and each document's, side by side. Nothing
   forces them to match.

5. **A file or part can start at the revision it already has** elsewhere
   (Rev D), given when it is uploaded or created. An admin can correct a
   file's letter until its first release, never after.

6. **There is no workspace-wide revision scheme.** A revision continues in the
   scheme it starts in: A, B, C; 1, 2, 3; R1, R2. The setting that claimed to
   choose one did nothing, and is gone.

## Why each was decided this way

**The letter moves at the first check-in (question 1: yes).** A revision
letter describes content. A file that has been reopened and not touched holds
exactly the bytes released as Rev B; calling it Rev C is false, and it showed:
the header said "Rev C" while the Versions tab called the same version "Rev
B". The bigger cost was a reopen made by mistake. There was no way back except
to check something in and release it, which leaves a Rev C on the record that
changed nothing. An auditor, or a supplier comparing drawings, will ask what
changed in C, and the honest answer was "someone clicked the wrong button".

What decides "is this the first check-in since the release" is not stored. The
released version's own row holds the letter it was checked in under; if the
file is still at that letter, the letter has not moved since the release, and
this check-in moves it. A file reopened before this rule already moved its
letter at the reopen, so it no longer matches and is not moved a second time.

**A first release keeps the part's revision (question 2: yes).** The first
release of a new part is not a change to it. The old rule (the first release
must be a later revision) meant Rev A of every part never existed on paper,
and the first thing anyone outside the company saw was Rev B of something
with no Rev A. The rule it came from is right for a part that is already
released: releasing that again at the same revision would publish a change
under the revision it replaces. It still applies there.

**Part and document revisions stay independent (question 3: yes).** A
correction to a drawing that does not change form, fit or function (a typo in
a note, a clearer view) revises the drawing and not the part. Forcing the two
to match means revising parts that did not change, or blocking a drawing
correction behind a part change. The cost is that "Rev B" alone is ambiguous,
so the app always says which record a letter belongs to.

**The Revision Scheme setting is removed (question 4: remove).** It was saved
and read by nothing, so an admin who chose "Numeric" had been told something
untrue. It is also not needed: with a starting revision on upload (rule 5), a
team that wants numbers starts its files at 1 and the sequence continues in
numbers.

## What must not be undone

- **Do not move a file's letter anywhere but the check-in.** Three paths
  reopen a released file (the vault, a bulk state change, and an approval
  completing). All three used to move the letter; none does now. One function
  does, `revisionForNewVersion`, called where a version row is written.
- **Cancelling a reopen asks for no approval, and that is deliberate.**
  Nothing new is released: the file goes back to the version and revision that
  were already approved. It is refused the moment a version has been checked
  in, because from then on there is a change.
- **A file may not start at a reserved letter (I, O, Q, S, X, Z); a part
  may.** Nothing can name a file's next revision, so a file at S could never
  be reopened. A part's next revision can be typed on the ECO.
- **The app asks the database before relying on rule 3.** Migrations are
  pasted by hand, so the app can be ahead of the database. Until
  `implement_eco_capabilities()` answers (migration 081), a first release
  still has to name a later revision, exactly as before. Relaxing the app
  first would let an ECO be approved and then refused at the last step.
