# Lab move API

A lab moving in from another system brings its exports once: people, freezers
and boxes, projects, registry entries, samples and materials. A move checks
every row of every file before anything is saved, then saves the items in the
background in short batches, so the rest of the lab keeps working while up to
50,000 items come in.

Everything here is for owners and admins. A token acts as the person it
belongs to.

| Operation             | Scope       | Does                                                         |
| --------------------- | ----------- | ------------------------------------------------------------ |
| `create_lab_move`     | `lab:write` | Opens a move in `draft`.                                     |
| `add_lab_move_items`  | `lab:write` | Adds checked items, up to 5,000 a call and 50,000 a move.    |
| `lab_move_already_in` | `lab:read`  | Old IDs earlier moves brought in. Changes nothing.           |
| `start_lab_move`      | `lab:write` | Starts saving in the background, or resumes a stopped move.  |
| `run_lab_move_batch`  | `lab:write` | Saves the next batch now (the background runner does this).  |
| `stop_lab_move`       | `lab:write` | Stops after the current batch.                               |
| `undo_lab_move`       | `lab:write` | Archives what the move brought in, keeping what was changed. |
| `get_lab_move`        | `lab:read`  | The move, its counts and any failed or kept items.           |

Settings, Lab setup, Move your lab in does the same for a person: drop every
export at once, match columns and values, see the full check, then move in.
The assistant answers "how is my move going" from `get_lab_move`.

`moved_in_origins` holds where a moved-in record or project came from, and
every member can read it. The moves and their items are read through
`get_lab_move`, for owners and admins.
