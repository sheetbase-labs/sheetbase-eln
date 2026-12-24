import { IconButton } from '#/components/ui/icon-button'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { TableCell, TableRow } from '#/components/ui/table'
import { t } from '#/copy'
import type { MoveAttachment } from '#/lib/move-in/attachments'
import type { MoveCheck } from '#/lib/move-in/check'
import { updateDraft } from '#/lib/move-in/draft'
import { formatCount } from '#/lib/move-in/format'
import { MOVE_KINDS } from '#/lib/move-in/kinds'
import type { MoveKind } from '#/lib/move-in/kinds'
import { readMoveFile, withKind } from '#/lib/move-in/files'
import { kindLabel } from '#/lib/move-in/report'

/** A data file's rows, or a notebook's size: what there is to move. */
function amount(a: MoveAttachment): string {
  if (a.kind === 'datafiles' && a.rows !== null)
    return t('moveIn.files.dataRows', { count: formatCount(a.rows) })

  return a.kind === 'notebooks'
    ? t('moveIn.files.notebookSize', {
        size: (a.file.size / (1024 * 1024)).toFixed(1),
      })
    : ''
}

async function becomeTable(a: MoveAttachment, kind: MoveKind) {
  const read = await readMoveFile(a.file)

  updateDraft((d) => ({
    ...d,
    attachments: d.attachments.filter((x) => x.id !== a.id),
    files: [...d.files, withKind(read, kind)],
  }))
}

/** The rows of the files table for notebooks and data files. */
export function AttachmentRows({
  attachments,
  check,
  firstNumber,
}: {
  attachments: readonly MoveAttachment[]
  check: MoveCheck | null
  firstNumber: number
}) {
  return attachments.map((a, i) => {
    const n = check?.problems.filter((p) => p.fileId === a.id).length ?? 0
    const tone: Tone = !check ? 'draft' : n > 0 ? 'warn' : 'ok'

    return (
      <TableRow key={a.id}>
        <TableCell>{firstNumber + i}</TableCell>
        <TableCell>
          {a.kind === 'notebooks' ? (
            kindLabel(a.kind)
          ) : (
            <Select
              size="sm"
              className="min-w-36"
              aria-label={t('moveIn.files.kindLabel', { file: a.name })}
              value="datafiles"
              onChange={(e) => {
                const kind = MOVE_KINDS.find((k) => k === e.target.value)

                if (kind) void becomeTable(a, kind)
              }}
            >
              <option value="datafiles">{kindLabel('datafiles')}</option>
              {MOVE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kindLabel(kind)}
                </option>
              ))}
            </Select>
          )}
        </TableCell>
        <TableCell>
          <code className="text-id">{a.name}</code>
        </TableCell>
        <TableCell align="right">{amount(a)}</TableCell>
        <TableCell className="text-fg-muted">
          {t('moveIn.files.none')}
        </TableCell>
        <TableCell>
          <Status tone={tone}>
            {!check
              ? t('moveIn.files.stateNotChecked')
              : n > 0
                ? t('moveIn.files.stateNeedYou', { count: n })
                : t('moveIn.files.stateReady')}
          </Status>
        </TableCell>
        <TableCell align="right">
          <IconButton
            icon="x"
            variant="quiet"
            label={t('moveIn.files.remove', { file: a.name })}
            onClick={() =>
              updateDraft((d) => ({
                ...d,
                attachments: d.attachments.filter((x) => x.id !== a.id),
              }))
            }
          />
        </TableCell>
      </TableRow>
    )
  })
}
