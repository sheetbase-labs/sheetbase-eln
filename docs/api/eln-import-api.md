# ELN import API

Bring notebooks from another ELN into a project. The archive format is `.eln`,
the ELN Consortium interchange format (a ZIP holding an RO-Crate). eLabFTW,
RSpace, Chemotion, openBIS and Sheetbase itself export it. See
[Export and import](export-api.md#eln-archives) for the archive layout and
[Moving in from another ELN](../trust/migrating-from-another-eln.md) for what to
expect.

## What arrives

- One **draft** experiment per experiment in the archive, with the importing
  person as author: title, tags and written text, then a closing note that names
  the original identifier.
- **Attached files.** Each file is stored like any upload (a file record in the
  project, searchable text where the type allows) and shown as a file block in
  the notebook. A Sheetbase archive keeps its file blocks where they were; a
  foreign crate gets its files after the text. Datasets the source cited as CSV
  arrive as files too.
- Anything left out is listed in `warnings`: signatures and audit history,
  blocks that are not text or files, files whose checksum does not match, files
  of a type Sheetbase does not accept, files over the size limit and files the
  crate names but the archive does not hold.

Imported experiments are not signed. In a regulated lab the old system remains
the signed record.

## Endpoint

`POST /api/import/eln?projectId=<uuid>`

Send the archive as the request body (up to 64 MiB), or name one already stored
as a file with `&fileRecordId=<uuid>` and send no body. The second form is what
the assistant, MCP and scripts use: put the archive in the project as a file
(media type `application/octet-stream`), then import it.

Authenticate with the session, or a personal API token holding
`projects:write` (and `files:write`, because the import creates files).

Answers `201`:

```json
{
  "importId": "…",
  "created": [
    { "id": "…", "identifier": "EXP-0123", "title": "Gel run 4", "files": 2 }
  ],
  "warnings": [
    "Gel run 4: signatures and audit history stay with the source; …"
  ]
}
```

| Status | Code              | Meaning                                                              |
| ------ | ----------------- | -------------------------------------------------------------------- |
| 400    | `invalid_archive` | Not an `.eln` archive, or its metadata is unreadable.                |
| 400    | `empty_body`      | No body and no `fileRecordId`.                                       |
| 404    | `not_found`       | The project, or the named file, is not visible to the caller.        |
| 413    | `too_large`       | The archive is over 64 MiB.                                          |
| 422    | `import_failed`   | An experiment could not be made; `created` lists the ones that were. |

## Event

`eln.imported` (family `import`) is sent once when an import finishes. It
carries `importId`, `projectId`, `experimentIds`, and the counts `experiments`,
`files` and `warnings`. It can start a pipeline. Each experiment also sends
`record.created`, and each file `file.uploaded`.

## From the assistant

Upload the `.eln` archive to the project as a file and ask the assistant to
import it. It offers the **Import notebooks** card (`sheetbase.eln.import`)
naming the project and the archive; pressing the button runs the import and
opens the first imported notebook.

## MCP

`sheetbase.eln.import` takes `projectId` and `fileRecordId`. Put the archive in
place first with `sheetbase.file.upload` (up to 700 KB; send bigger archives
with the file routes). It needs a personal token with `projects:write` and
`files:write`, and the workspace setting "Agents can act in the lab".

## SDKs

Python: `client.projects.import_eln(project_id, path_or_bytes)` returns the
reply above. TypeScript: `client.projects.importEln(projectId, bytes)`.

## Pipelines

Start a pipeline on `eln.imported` (for example to tag or review every imported
experiment). There is no pipeline action that imports, because an import needs
the archive's bytes; a script step can call the route above.
