import { ImportParseError, parseImportBytes } from '#/lib/import-parse'

import { guessColumns, guessKind } from './guess'
import { KIND_TARGETS } from './kinds'
import type { MoveKind, MoveTarget } from './kinds'
import type { MoveFile } from './check'

export const MOVE_FILE_ACCEPT = '.csv,.tsv,.xlsx,.json,.eln'

/** A file that cannot be moved in, with the reason in plain words. */
export class MoveFileError extends Error {}

let counter = 0

/** Read one export into a file the check can use, with guesses filled in. */
export async function readMoveFile(file: File): Promise<MoveFile> {
  let preview

  try {
    preview = await parseImportBytes(await file.arrayBuffer(), {
      fileName: file.name,
    })
  } catch (cause) {
    throw new MoveFileError(
      cause instanceof ImportParseError ? cause.message : String(cause),
    )
  }

  const sheet = preview.sheets.find((s) => s.rows.length > 0)

  if (!sheet) throw new MoveFileError('The file has no rows.')

  const headers = sheet.headers
  const rows = sheet.rows.map((row) => headers.map((h) => row[h] ?? ''))
  const kind = guessKind(file.name, headers)

  counter += 1

  return {
    id: `f${counter}`,
    name: file.name,
    source: file,
    kind,
    headers,
    rows,
    columns: guessColumns(kind, headers, rows).map(({ target, unit }) => ({
      target,
      unit,
    })),
  }
}

/** Change what a file holds; its columns are guessed again for the new kind. */
export function withKind(file: MoveFile, kind: MoveKind): MoveFile {
  return {
    ...file,
    kind,
    columns: guessColumns(kind, file.headers, file.rows).map(
      ({ target, unit }) => ({ target, unit }),
    ),
  }
}

export function withTarget(
  file: MoveFile,
  index: number,
  target: MoveTarget,
): MoveFile {
  return {
    ...file,
    columns: file.columns.map((c, i) => (i === index ? { ...c, target } : c)),
  }
}

/** The targets a column of this file may go to. */
export const targetsFor = (file: MoveFile) => KIND_TARGETS[file.kind]
