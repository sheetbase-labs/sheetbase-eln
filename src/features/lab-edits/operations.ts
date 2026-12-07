import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const card = (tool: string) => ({
  tool,
  presentation: 'card' as const,
  vocabulary: 'propose' as const,
})

const DOCS = 'lab-edits-api.md'

export const LAB_EDITS_OPERATIONS = defineOperations([
  {
    name: 'update_instrument',
    label: 'Edit an instrument’s details',
    summary: 'Change an instrument’s name, type, make, model, serial or place',
    description:
      'Omit a field to keep it; send an empty string to clear the make, model, serial number, place or owner. The name cannot be empty and a serial number must be unique in the workspace. Needs permission to manage instruments. Returns the instrument. Sends `instrument.updated`.',
    kind: 'write',
    inputs: [
      note('p_instrument_id', 'uuid', 'Instrument id.'),
      note('p_name', 'text', 'The instrument’s name.', false, true),
      note(
        'p_instrument_type',
        'text',
        'One of `qpcr`, `sequencer`, `spectrophotometer` or `other`.',
        false,
        true,
      ),
      note('p_vendor', 'text', 'The make, such as `Bio-Rad`.', false, true),
      note('p_model', 'text', 'The model.', false, true),
      note('p_serial_number', 'text', 'The serial number.', false, true),
      note('p_location', 'text', 'Where it stands.', false, true),
      note(
        'p_owner_id',
        'text',
        'Who looks after it (their user id).',
        false,
        true,
      ),
    ],
    result: 'row:instruments',
    assistant: card('sheetbase.instrument.update'),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'update_calendar_resource',
    label: 'Edit a room, hood or bench',
    summary: 'Rename, move or resize something that can be booked',
    description:
      'Changes a bookable item that is not an instrument, such as a room, a hood or a bench. Omit a field to keep it; an empty `p_location` clears it. Instruments are edited with `update_instrument`. Needs a workspace writer. Returns the item. Sends `resource.updated`.',
    kind: 'write',
    inputs: [
      note('p_resource_id', 'uuid', 'The bookable item’s id.'),
      note('p_name', 'text', 'Its name.', false, true),
      note(
        'p_code',
        'text',
        'A short code, unique in the workspace.',
        false,
        true,
      ),
      note('p_resource_type', 'text', '`room` or `equipment`.', false, true),
      note('p_location', 'text', 'Where it is.', false, true),
      note('p_capacity', 'int', 'How many can use it at once.', false, true),
      note(
        'p_timezone',
        'text',
        'Its time zone, such as `Europe/London`.',
        false,
        true,
      ),
    ],
    result: 'row:calendar_resources',
    assistant: card('sheetbase.resource.update'),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'set_calendar_resource_archived',
    label: 'Archive a room, hood or bench',
    summary: 'Put a bookable item away, or bring it back',
    description:
      'An archived item cannot be booked and drops out of the pickers; its past bookings stay. Instruments are retired with `set_instrument_retired`. Needs a workspace writer. Returns the item. Sends `resource.updated`.',
    kind: 'write',
    inputs: [
      note('p_resource_id', 'uuid', 'The bookable item’s id.'),
      note('p_archived', 'bool', 'True to archive it, false to bring it back.'),
    ],
    result: 'row:calendar_resources',
    assistant: card('sheetbase.resource.archive'),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'update_recurring_schedule',
    label: 'Change a repeating booking or experiment',
    summary: 'Change how a repeat runs from now on',
    description:
      'Changes the title, how often it repeats, when it ends, its times or its notes. Omit a field to keep it. The repeat rule (`p_frequency`, `p_interval_count`, `p_weekdays`, `p_offsets_days`) is read as one piece; send `p_clear_end` to replace the end date and the count with the ones sent (or none). Bookings still ahead are cancelled and made again to the new pattern; past ones, and experiments already made, stay. Only the person who set the repeat up can change it. Returns the schedule, what was made and how many bookings were cancelled. Sends `recurring.updated`.',
    kind: 'write',
    inputs: [
      note('p_schedule_id', 'uuid', 'The repeating schedule’s id.'),
      note('p_title', 'text', 'Its title.', false, true),
      note(
        'p_frequency',
        'text',
        '`daily`, `weekly`, `monthly` or `offsets` (set days after the start).',
        false,
        true,
      ),
      note(
        'p_interval_count',
        'int',
        'Every this many days, weeks or months.',
        false,
        true,
      ),
      note(
        'p_weekdays',
        'int[]',
        'Weekly only: days 1 (Monday) to 7 (Sunday).',
        false,
        true,
      ),
      note(
        'p_offsets_days',
        'int[]',
        'Offsets only: days after the start.',
        false,
        true,
      ),
      note('p_ends_on', 'date', 'The last day it can run.', false, true),
      note(
        'p_max_occurrences',
        'int',
        'Stop after this many runs.',
        false,
        true,
      ),
      note(
        'p_clear_end',
        'bool',
        'True to remove the end date and the count.',
        false,
        true,
      ),
      note(
        'p_start_time',
        'time',
        'Bookings only: when each starts.',
        false,
        true,
      ),
      note('p_end_time', 'time', 'Bookings only: when each ends.', false, true),
      note(
        'p_lead_days',
        'int',
        'Experiments only: how many days ahead each is made.',
        false,
        true,
      ),
      note(
        'p_notes',
        'text',
        'Notes. An empty string clears them.',
        false,
        true,
      ),
    ],
    result: 'json',
    assistant: card('sheetbase.recurring.update'),
    docsPage: DOCS,
  },
])
