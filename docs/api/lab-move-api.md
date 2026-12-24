# Lab move API

A lab moving in from another system brings its exports once: people, freezers
and boxes, projects, registry entries, samples and materials. A move checks
every row of every file before anything is saved, then saves the items in the
background in short batches, so the rest of the lab keeps working while up to
50,000 items come in.

Everything here is for owners and admins. A token acts as the person it
belongs to.

| Operation             | Scope       | Does                                                          |
| --------------------- | ----------- | ------------------------------------------------------------- |
| `create_lab_move`     | `lab:write` | Opens a move in `draft`.                                      |
| `add_lab_move_items`  | `lab:write` | Adds checked items, up to 5,000 a call and 50,000 a move.     |
| `lab_move_already_in` | `lab:read`  | What earlier moves and the lab already hold. Changes nothing. |
| `start_lab_move`      | `lab:write` | Starts saving in the background, or resumes a stopped move.   |
| `run_lab_move_batch`  | `lab:write` | Saves the next batch now (the background runner does this).   |
| `stop_lab_move`       | `lab:write` | Stops after the current batch.                                |
| `undo_lab_move`       | `lab:write` | Archives what the move brought in, keeping what was changed.  |
| `get_lab_move`        | `lab:read`  | The move, its counts and any failed or kept items.            |

Settings, Lab setup, Move your lab in does the same for a person: drop every
export at once, match columns and values, see the full check, then move in.
The assistant answers "how is my move going" from `get_lab_move`.

`moved_in_origins` holds where a moved-in record or project came from, and
every member can read it. The moves and their items are read through
`get_lab_move`, for owners and admins. Leave out its id for the latest move.

## The order items are saved in

Items are saved in the order they were added, so add them so that every link
points at something already saved: people, then storage, projects, registry
entries, samples and materials, and a parent before the samples made from it.
The app's checker (`src/lib/move-in`) does this for you.

## An item

```json
{
  "kind": "samples",
  "key": "samples-file:lg 00013",
  "name": "HEK293 p12 lysate",
  "oldId": "LG-00013",
  "type": { "kind": "existing", "id": "…", "label": "Lysate" },
  "quantity": { "value": 250, "unit": "uL" },
  "storagePlace": ["Freezer A (-80)", "R2", "Box 5", "A2"],
  "project": { "kind": "moved", "key": "projects-file:prj 7" },
  "madeFrom": { "kind": "moved", "key": "samples-file:lg 00012" },
  "firstMadeOn": "2019-04-03",
  "firstMadeBy": { "kind": "moved", "key": "people-file:#1" },
  "recordedApprovals": "Approved in LabGuru by J. Smith on 4 Apr 2019"
}
```

- `kind`: `people`, `storage`, `projects`, `registry`, `samples` or
  `materials`. A registry entry also needs `recordKind`, the record type it
  becomes (such as `construct`).
- `key`: unique in the move. Another item points at this one with
  `{ "kind": "moved", "key": "<key>" }`.
- `oldId`: the item's ID in the old system. It becomes an alias, so search and
  links by the old ID open the item, and a later move skips it.
- A value chosen once for many rows is `{ "kind": "existing", "id", "label" }`,
  `{ "kind": "new", "label" }` or, for a person with no account here,
  `{ "kind": "former-member", "label" }`.
- `storagePlace` is read from the right: a well label (A1, H12) is the box
  position, then the box, the rack and the freezer. Existing freezers, racks
  and boxes with the same names are used; new freezers go in the move's room,
  with a "Shelf 1". A new box is made big enough for every position the move
  puts in it.

## Notebooks and data files

A move also brings in the lab's notebooks and data files. Each file is one
item, saved after every other kind, so whatever it links to has already
moved in. Store the file first, then name it in the item:

```json
{ "kind": "notebooks", "key": "n:bench-2019", "name": "Bench 2019.eln",
  "fileRecordId": "<a file stored in the project>", "sha256": "<its checksum>" }
{ "kind": "datafiles", "key": "d:plate-reads", "name": "Plate reads.csv",
  "importFileId": "<the id POST /api/import/files returned>", "sha256": "<its checksum>" }
```

- **Notebooks** (`.eln` archives) go through the same import as a project's
  "Import from another ELN". Each experiment arrives as a draft in the item's
  `project` (or the move's project). Its ID in the old system becomes an
  alias, and its origin says where it came from. Approvals from the old
  system stay as text in `recordedApprovals`.
- **Data files** (CSV, TSV or Excel, up to 3,000 rows, as any data import)
  become a new dataset in the project, with columns read from the file. A
  cell holding an old system's ID that one moved-in record now answers to is
  replaced by that record's ID, so the data still points at the same sample.
  A bigger file fails with the reason; bigger tables stay in the lakehouse.

The background runner brings files in one at a time, as the person who
started the move. `run_lab_move_batch` saves everything else and reports the
files still waiting as `files`. A file that fails is listed with the reason
like any other item. A re-run knows a file an earlier move brought in by its
name and `sha256`. Undo archives a notebook's experiments and a data file's
dataset, unless someone changed them since.

## What a moved-in item says about itself

An item's own created date and creator are the move and the person who ran
it: nothing is backdated. Where it came from is kept beside it in
`moved_in_origins`: the old system, the old ID, when and by whom it was first
made there, and any approval recorded there, as text.

A person from the old system is matched to a member by email. Anyone without
an account stays a name only: never a user, member, reviewer, assignee or
signer. Anything signed or approved in the old system comes in as text, never
as a Sheetbase signature, review or approval.

Every saved item has its own audit entry, as if a person had made it.

## Moving in again

A second move, such as the same exports a week later, skips what is already
here. Check rows against `lab_move_already_in(p_source)` before adding them:

- An item with an old ID matches anything an earlier move saved with it.
- A person matches a member, or a person an earlier move named, by email and
  then by name.
- A project, sample, material or registry entry without an old ID matches one
  an earlier move from the same source saved with the same name.
- Freezers, racks and boxes with the same names are used again, never copied.

A row that matches one thing is skipped, and rows that point at it link to
what is already here (`{ "kind": "existing", "id": ... }`). A row that matches
more than one thing, or two rows of one file that can't be told apart, is not
guessed: the check asks whether to leave them out or add them as new.

## Failures, stopping and undo

One item that fails, such as a box position outside the box, is marked failed
with the reason and the rest carry on. `get_lab_move` lists the failures;
`start_lab_move` on a finished or stopped move tries them again.

`undo_lab_move` never deletes. The move becomes `undoing`, and the background
runner takes it back in short batches like the ones that saved it, so others
keep working; `get_lab_move` shows `undone` when it has finished. It archives
every item the move made that nobody has changed or used since, frees its box position and takes its old ID
off, so a later move can bring it in again. Each item keeps its audit history:
it reads "moved in", then "archived". An item someone changed, or that other
work links to, is kept and listed with the reason; a project with kept work in it stays.
People and empty freezers and boxes stay.

## Events

| Event               | When                                               |
| ------------------- | -------------------------------------------------- |
| `lab_move.started`  | The move starts or resumes.                        |
| `lab_move.progress` | About every 2,000 items while it runs.             |
| `lab_move.finished` | The last item is saved; carries counts per kind.   |
| `lab_move.undone`   | The move is undone; carries how many items stayed. |

Each item also sends its own events, such as `record.created`.

## Size

A move brings in at most 50,000 items. A large lab's freezers hold about
10,000 to 50,000 tubes. Batches of 500 keep other people's saves waiting under
about half a second, and 50,000 items take a few minutes. Lakehouse and
connector imports keep their own 3,000-row limit: big tables stay in the
lakehouse.
