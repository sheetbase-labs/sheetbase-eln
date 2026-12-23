# Units and storage unit types

A lab can add its own units and its own kinds of storage unit. Both are in
**Settings** (Units, and Storage), for people who may edit the schema (owners,
admins and stewards), and on every other surface: the assistant, MCP, the API
and Python SDK, pipelines and webhooks (see [lab-api.md](lab-api.md) for scopes
and how tokens work). Writes need the `schema:write` scope.

## Units

The built-in table (`lab_units`) covers mass, volume, amount, concentration,
time, temperature, length, pressure and flow rate. A unit you add sits in a
**kind** (`dimension`): an existing one such as `mass`, or a new one such as
`count`. It converts to the kind's base as `value * factor / divisor`. Its
symbol and aliases can't be a built-in unit or another of yours, so a typed unit
always means one thing. The built-in table is read first.

Values typed in your unit convert like any other: `2 vial` into a field that
stores `plate` converts when both are in the `count` kind with factors.
Deleting a unit leaves stored values as they are; they stop converting.

Read your units from `workspace_units`.

### `create_workspace_unit`

Add a unit. Inputs: `p_symbol`, `p_dimension`, `p_factor`, optional
`p_aliases`, `p_divisor` and `p_ucum`, the unit's public UCUM code when it has
one (no spaces). `workspace_units.ucum` holds it, and field meanings, the lake
and exports use it for units the built-in table doesn't know. Returns the unit.
Sends `unit.created`.

### `update_workspace_unit`

Change a unit's symbol, aliases, kind, factor or `p_ucum`. Leave out what
stays; empty text clears the UCUM code. Sends `unit.updated`.

### `delete_workspace_unit`

Delete a unit you added. Sends `unit.deleted`.

## Storage unit types

A storage unit's `unit_type` is one of the built-in freezer, fridge, cryo,
incubator, ambient, dewar and cabinet, or a type you add. Read yours from
`storage_unit_types`.

### `create_storage_unit_type`

Add a type: `p_key` (lower-case letters, digits, `-` and `_`) and `p_label`.
Sends `storage_unit_type.created`.

### `rename_storage_unit_type`

Change the name people see. The key stays, so storage units keep their type.
Sends `storage_unit_type.updated`.

### `delete_storage_unit_type`

Delete a type. Refused while any storage unit has it. Sends
`storage_unit_type.deleted`.
