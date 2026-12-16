# A record shows its own history, to anyone who can see the record

**Status:** active
**Decided:** 2026-12-16
**Applies to:** `src/lib/record-history.ts`, `src/lib/record-history-text.ts`, `GET /api/{files,parts,ecos,boms,issues}/[id]/history`, `RecordHistory`

## The rule

1. **Every file, part, ECO, BOM and issue has a History on its own page.** One line an
   event, newest first, in plain words, with a link to the ECO or release
   involved: "Released as Rev B by ECO-0011." "Reopened to start Rev C."
   "Checked in version 4."
2. **It is gated by the right to see the record, not by `audit.view`.** Each
   route resolves its record through the scoped client first (for a file,
   through `loadFile`, which applies the folder check), then reads the audit
   rows for it.
3. **The audit log is the only store.** History is a reading of `audit_logs`,
   not a second table. `loadRecordHistory` picks the rows; `describeHistoryRow`
   turns each into a sentence.
4. **A new audit action for one of these records gets a sentence** in
   `record-history-text.ts`, with a test. Without one it still reads as words
   (the action's label), never as a dotted key.
5. **An audit row for one of these records carries the record's name or
   number** in `details` (`name`, `partNumber`, `ecoNumber`, `bomName`), so the
   audit log can still name it after the record is gone.

## Why not behind `audit.view`

`audit.view` gates the tenant-wide log, and only Admins and Managers hold it.
The log was the only place any of this showed, so the engineer looking at a
drawing could not see who released it, which ECO carried it, or why it was
reopened: the questions the product exists to answer. Someone who may open a
record may know what happened to it. The tenant-wide view of everything,
including who downloaded what, stays behind the permission.

## What a history includes

Rows are logged against one record, and a record's story involves others:

| Record | Rows                                                                                                                                                                                         |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File   | Its own. Approval requests and decisions for it, and ECO releases of it, are logged against the file.                                                                                        |
| Part   | Its own, the status changes of the ECOs that carried it, and the state changes of its documents.                                                                                             |
| ECO    | Its own. Its items and approval decisions are logged against it.                                                                                                                             |
| BOM    | Its own.                                                                                                                                                                                     |
| Issue  | Its own: who picked it up, what was linked, how it closed, whether it came back. Replies stay in its thread, and a linked project is never named, because the board is not open to everyone. |

A row about a related record is prefixed with that record's name
("ECO-0011: Approved."). A part's history neither follows nor names a document
in a folder the caller cannot view.

**Left out on purpose:** downloads and thumbnail changes. They are in the
audit log. They are not part of how the record came to be what it is, and a
drawing downloaded forty times would bury its three releases.

## Sentences are made from ids, not from `details` alone

Older rows often lack names: an ECO's "item added" row carries a part id, a
BOM status row carries only the statuses. The reader looks names up by id
(`HistoryContext.names`), and reads a file's versions to say which revision a
release was at and to quote a check-in comment. A release row does not record
its revision, so it is the letter of the newest version checked in by then;
it is never derived by arithmetic on another letter.

The text is made on the server. The client shows `text`, `detail`, `actor`,
`at` and `link`, and knows nothing about audit actions.

## Paging

Newest first, 50 an answer, with a cursor of `<createdAt>|<id>`. The id breaks
ties: `implement_eco` stamps every row it writes with one timestamp, so a
cursor on the timestamp alone would skip rows at a page boundary.

## Related

- [`tenant-isolation.md`](tenant-isolation.md) — `audit_logs` carries a
  tenantId, so the scoped client filters every read here.
- [`supplier-access.md`](supplier-access.md) — the released version the
  history's "Released as Rev B" refers to.
