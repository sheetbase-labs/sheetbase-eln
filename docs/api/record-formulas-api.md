# Record formulas API

A field of a record type can be **calculated**: its value is a formula over the
other fields of the same record, such as `=[mass_g]*2`. The app works the value
out and stores it with the record's other values, so it sorts, filters, exports
and reads through the API, the lake tables and the setup file like any other
field. Nobody types it.

| What                        | MCP and assistant                         | Python SDK                                                | Needs          |
| --------------------------- | ----------------------------------------- | --------------------------------------------------------- | -------------- |
| Define a formula on a field | `replace_record_model_version_definition` | `client.rpc.replace_record_model_version_definition(...)` | `schema:write` |
| Read a value                | the record's `custom_fields`              | `client.canonical.read("records")`                        | `lab:read`     |
| Read why a value is empty   | `sheetbase.lab.read` on the table         | `client.canonical.read("record_formula_results")`         | `lab:read`     |

## Defining one

On a draft version of a record type, a field with a formula in its
`validation`:

```json
{
  "field_name": "per_well",
  "label": "Per well",
  "logical_type": "decimal",
  "nullable": true,
  "validation": { "formula": "=[cells]/[wells]" }
}
```

- The result is a number (`integer` or `decimal`) or `text`. The field may be
  empty, takes no default and is never required.
- `[key]` reads another field of the record by its key: a number, text or
  yes/no field that people fill in. A formula cannot read another calculated
  field or its own.
- The unit of a number follows from the fields it reads, as in a sheet: adding
  two masses gives a mass, dividing a mass by a count gives a mass, and a
  formula that mixes units that do not add up is refused. A ratio of two values
  in the same unit has none.
- A value that is not filled in leaves the answer empty, and
  `record_formula_results` says what it waits for. A divide by zero, a text
  where a number is needed or an integer field whose answer has decimals leaves
  it empty with the reason. A result at a detection limit (`<0.5`) is refused
  as an input in the same way a sheet refuses it.
- Publishing the version makes the field live for new records and for records
  that move to it. A record keeps the formula of the version it is pinned to.

## When values change

The app works a record's calculated values out when it is saved in the app or
opened, and a sweep does the same about every 30 seconds for records changed by
the API, an import or a pipeline. Writing the value yourself is refused (`SB071`).
A change of value is an ordinary record update, so it reaches webhooks,
pipelines and the audit trail as one.

**A signed record keeps its values.** A record that is locked by a signature, or
is waiting for review, is never recalculated, whatever changes in the model
afterwards. A record cannot be signed while its calculated values are behind its
fields (`SB097`); open it and try again a moment later.
