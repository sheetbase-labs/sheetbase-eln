# Editing lab items API

Instruments, rooms and benches, repeating bookings and experiments, shipments,
box positions, a record's other names and saved plate layouts can all be
changed after they are made. Every change is reachable with a token, from the
assistant, over MCP, in pipelines and through webhooks, the same way as the rest
of the lab (see [lab-api.md](lab-api.md) for scopes and how tokens work).

- Actions need `lab:write` and run as the person a **personal token** belongs
  to. The database makes the same checks as the app.
- Actions are `POST /api/db/rpc/<name>` with the `p_` arguments. Leave an
  argument out to keep a field as it is; where a field can be empty, send an
  empty string to clear it.
- Over MCP, actions run through `sheetbase.lab.act`, under the workspace's agent
  permissions. In the assistant each one is a card the person presses.
- Webhook events: `instrument.updated`, `resource.updated` and
  `recurring.updated`. See [event-catalogue.md](event-catalogue.md).

## Already available, now also in the app

These were reachable by token and the assistant before and now have screens.
They are documented in [lab-api.md](lab-api.md) and
[experiments-reviews-api.md](experiments-reviews-api.md).

| Action                                               | Where in the app                                           |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| `update_shipment`                                    | Shipments: open a shipment, then Edit                      |
| `set_position_status`, `remove_sample_from_position` | Settings > Lab > Storage: click a position in a box        |
| `add_record_alias`, `remove_record_alias`            | Any record page: Also known as, in the side panel          |
| `save_plate_layout_template`                         | New plate run: Save this layout, Start from a saved layout |

An empty string for the carrier, tracking reference or notes of a shipment now
clears it.

## Actions

### `update_instrument`

Change an instrument's details. Needs permission to manage instruments.

| Argument            | Type | What it is                                           |
| ------------------- | ---- | ---------------------------------------------------- |
| `p_instrument_id` * | uuid | Instrument id.                                       |
| `p_name`            | text | The name. It cannot be empty.                        |
| `p_instrument_type` | text | `qpcr`, `sequencer`, `spectrophotometer` or `other`. |
| `p_vendor`          | text | The make. An empty string clears it.                 |
| `p_model`           | text | The model. An empty string clears it.                |
| `p_serial_number`   | text | The serial number, unique in the workspace.          |
| `p_location`        | text | Where it stands. An empty string clears it.          |
| `p_owner_id`        | text | Who looks after it (their user id). Empty clears it. |

Returns the instrument. Sends `instrument.updated`, whose `changes` now also
name the type, make, model and serial number.

### `update_calendar_resource`

Rename, move or resize a room, hood or bench (not an instrument). Needs a
workspace writer.

| Argument          | Type | What it is                              |
| ----------------- | ---- | --------------------------------------- |
| `p_resource_id` * | uuid | The bookable item's id.                 |
| `p_name`          | text | Its name.                               |
| `p_code`          | text | A short code, unique in the workspace.  |
| `p_resource_type` | text | `room` or `equipment`.                  |
| `p_location`      | text | Where it is. An empty string clears it. |
| `p_capacity`      | int  | How many can use it at once.            |
| `p_timezone`      | text | Its time zone.                          |

Returns the item. Sends `resource.updated`.

### `set_calendar_resource_archived`

Put a room, hood or bench away, or bring it back. An archived item cannot be
booked and drops out of the pickers; past bookings stay.

| Argument          | Type | What it is                                  |
| ----------------- | ---- | ------------------------------------------- |
| `p_resource_id` * | uuid | The bookable item's id.                     |
| `p_archived` *    | bool | True to archive it, false to bring it back. |

Returns the item (`status` is `inactive` while archived). Sends
`resource.updated`.

### `update_recurring_schedule`

Change a repeating booking or experiment from now on. Only the person who set
it up can change how it repeats; anyone who manages instruments can still pause
or end it.

| Argument            | Type  | What it is                                              |
| ------------------- | ----- | ------------------------------------------------------- |
| `p_schedule_id` *   | uuid  | The repeating schedule's id.                            |
| `p_title`           | text  | Its title.                                              |
| `p_frequency`       | text  | `daily`, `weekly`, `monthly` or `offsets`.              |
| `p_interval_count`  | int   | Every this many days, weeks or months.                  |
| `p_weekdays`        | int[] | Weekly only: 1 (Monday) to 7 (Sunday).                  |
| `p_offsets_days`    | int[] | Offsets only: days after the start.                     |
| `p_ends_on`         | date  | The last day it can run.                                |
| `p_max_occurrences` | int   | Stop after this many runs.                              |
| `p_clear_end`       | bool  | True to replace the end date and count with those sent. |
| `p_start_time`      | time  | Bookings only: when each starts.                        |
| `p_end_time`        | time  | Bookings only: when each ends.                          |
| `p_lead_days`       | int   | Experiments only: how many days ahead each is made.     |
| `p_notes`           | text  | Notes. An empty string clears them.                     |

The repeat rule (`p_frequency`, `p_interval_count`, `p_weekdays`,
`p_offsets_days`) is read as one piece. Bookings still ahead are cancelled and
made again to the new pattern; past bookings, and experiments already made,
stay. Returns `schedule`, `result` (what was made, skipped or failed) and
`cancelled`. Sends `recurring.updated`.
