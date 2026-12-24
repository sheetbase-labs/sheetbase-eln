import { ImportParseError, parseImportBytes } from '#/lib/import-parse'

import { fixKey } from './check'
import type {
  KnownItems,
  MoveCheck,
  MoveProblem,
  PlannedFile,
  ProblemFix,
} from './check'
import { MOVE_DATA_FILE_ROWS } from './kinds'
import type { FileKind } from './kinds'
import { valueKey } from './values'

/** A notebook or data file the person dropped: kept whole, checked by its size. */
export interface MoveAttachment {
  id: string
  name: string
  kind: FileKind
  file: File
  sha256: string
  /** Rows of a data file. */
  rows: number | null
  /** Why the file can't be read, in plain words. */
  unreadable: string | null
}

let counter = 0

export const isNotebookName = (name: string) => /\.eln$/i.test(name)

async function sha256Of(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)

  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** A .eln is a zip archive; anything else can't be one. */
const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b

/** Read a notebook or data file far enough to check it, keeping the file whole. */
export async function readAttachment(
  file: File,
  kind: FileKind,
): Promise<MoveAttachment> {
  const buffer = await file.arrayBuffer()
  const sha256 = await sha256Of(buffer)
  let rows: number | null = null
  let unreadable: string | null = null

  if (kind === 'notebooks') {
    if (!isZip(new Uint8Array(buffer))) unreadable = 'Not a .eln archive.'
  } else {
    try {
      const preview = await parseImportBytes(buffer, { fileName: file.name })

      rows = preview.sheets.reduce((sum, s) => Math.max(sum, s.rows.length), 0)
    } catch (cause) {
      unreadable =
        cause instanceof ImportParseError ? cause.message : String(cause)
    }
  }

  counter += 1

  return {
    id: `a${counter}`,
    name: file.name,
    kind,
    file,
    sha256,
    rows,
    unreadable,
  }
}

/** The key a re-run finds a file by: its name and its content. */
export const attachmentKey = (
  a: Pick<MoveAttachment, 'kind' | 'name' | 'sha256'>,
) => `${a.kind}:file:${valueKey(a.name)}:${a.sha256.toLowerCase()}`

/**
 * Check the notebooks and data files: each is one item unless it is already
 * in, can't be read, or has too many rows. A fix leaves a file out.
 */
export function checkAttachments(
  attachments: readonly MoveAttachment[],
  context: {
    fixes: ReadonlyMap<string, ProblemFix>
    alreadyIn: KnownItems
    projectId: string | null
  },
): Pick<MoveCheck, 'files' | 'problems' | 'alreadyIn' | 'leftOut' | 'needYou'> {
  const files: PlannedFile[] = []
  const problems: MoveProblem[] = []
  let alreadyIn = 0
  let leftOut = 0

  for (const a of attachments) {
    const code = a.unreadable
      ? ('file-unreadable' as const)
      : (a.rows ?? 0) > MOVE_DATA_FILE_ROWS
        ? ('file-too-big' as const)
        : null

    if (context.alreadyIn.has(attachmentKey(a))) {
      alreadyIn += 1
      continue
    }

    if (code) {
      if (context.fixes.get(fixKey(a.id, code)) === 'leave-out-rows') {
        leftOut += 1
      } else {
        problems.push({
          code,
          fileId: a.id,
          kind: a.kind,
          rows: [],
          examples: [a.name],
        })
      }

      continue
    }

    files.push({
      key: attachmentKey(a),
      fileId: a.id,
      kind: a.kind,
      name: a.name,
      sha256: a.sha256,
      project: context.projectId
        ? { kind: 'existing', id: context.projectId }
        : undefined,
    })
  }

  return { files, problems, alreadyIn, leftOut, needYou: problems.length }
}
