# Record addresses

Every record has one lasting web address, `https://<your-sheetbase>/records/<id>`.
It is built from the record's id alone, so renaming, moving or archiving a
record never changes it. A person opening it gets the record page. A tool that
asks for data gets the record itself.

## Asking for data

Send an `Accept` header that names JSON or JSON-LD before HTML (or without it):

```
GET /records/0f8fad5b-d9cb-469f-a165-70867728950e
Accept: application/ld+json
Authorization: Bearer <token>
```

- `application/ld+json` returns JSON-LD with `@context`, `@id` (the address) and
  `@type`.
- `application/json` returns the same document without those keys.
- Anything else, including `*/*` and a browser's header, keeps the page.

A personal token needs `projects:read`, the same scope as reading `records`. A
signed-in browser session works too. Access rules are the caller's own.

## The document

| Key        | What it holds                                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `address`  | The record's own address.                                                                                                                                  |
| `fields`   | Each model field with a value: `value`, `unit` (text and UCUM code), `term` (key, label, ontology IRI) and, for a reference field, the target's `address`. |
| `links`    | Every link to another record: `type`, `kind`, `identifier` and the target's `address` (null when the target is not a record).                              |
| `archived` | True for an archived record, with `archivedAt`. Archived records still answer.                                                                             |

## What a caller learns

- A record that does not exist and one the caller may not read both answer `404
not_found` with the same body, so an address tells an outsider nothing.
- A deleted record answers `410` with its address, id, `status: "deleted"` and
  when, and no other detail.
- Nothing is public. A request with no session or token answers `401`.

## Where else the address appears

- **Exports:** `GET /api/export/record/<id>` carries `record.address` and an
  `address` on each link.
- **Webhooks and event hooks:** every event with a record has `recordAddress`
  beside `recordId`.
- **Lake tables:** every record-backed table has an `address` column.
- **Assistant and MCP:** `sheetbase.record.read` returns `address`.
- **Python SDK:** `client.records.address(id)` builds the address;
  `client.records.get_linked_data(id)` reads it as JSON-LD (`jsonld=False` for
  plain JSON). The async client has the same two methods.
