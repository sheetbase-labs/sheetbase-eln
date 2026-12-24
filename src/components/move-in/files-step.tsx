import { useRef } from 'react'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Icon } from '#/components/icons'
import { downloadTextFile } from '#/lib/download'
import { templateCsv, templateFileName } from '#/lib/move-in/templates'
import { FileDrop } from '#/components/ui/file-drop'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { IconButton } from '#/components/ui/icon-button'
import { t } from '#/copy'
import type { MoveCheck, MoveFile } from '#/lib/move-in/check'
import { MOVE_FILE_ACCEPT, readMoveFile, withKind } from '#/lib/move-in/files'
import {
  draftItemCount,
  needsProject,
  needsRoom,
  updateDraft,
} from '#/lib/move-in/draft'
import { isNotebookName, readAttachment } from '#/lib/move-in/attachments'
import { AttachmentRows } from './attachment-rows'
import type { MoveDraft } from '#/lib/move-in/draft'
import { LINK_TARGETS, MOVE_KINDS, MOVE_ITEM_LIMIT } from '#/lib/move-in/kinds'
import type { MoveKind } from '#/lib/move-in/kinds'
import { formatCount } from '#/lib/move-in/format'
import { kindLabel } from '#/lib/move-in/report'
import type { MoveOptions } from './move-options'

/** The kinds a file links to, from the columns it was matched to. */
function linksTo(file: MoveFile): MoveKind[] {
  const kinds = new Set<MoveKind>()

  for (const column of file.columns) {
    const kind = LINK_TARGETS[column.target]

    if (kind) kinds.add(kind)
  }

  return [...kinds]
}

function rowCount(file: MoveFile): string {
  const n = formatCount(file.rows.length)

  return n
}

/** Keep a table file whole, as a data file that becomes a dataset. */
async function becomeDataFile(file: MoveFile) {
  if (!file.source) return
  const read = await readAttachment(file.source, 'datafiles')

  updateDraft((d) => ({
    ...d,
    files: d.files.filter((f) => f.id !== file.id),
    attachments: [...d.attachments, read],
  }))
}

function FileTools({
  hasFiles,
  dropRef,
}: {
  hasFiles: boolean
  dropRef: React.RefObject<HTMLDivElement | null>
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {hasFiles ? (
        <Button
          variant="secondary"
          onClick={() =>
            dropRef.current
              ?.querySelector<HTMLInputElement>('input[type=file]')
              ?.click()
          }
        >
          <Icon name="upload" />
          {t('moveIn.files.addMore')}
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="quiet" />}>
          {t('moveIn.files.templates')}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {MOVE_KINDS.map((kind) => (
            <DropdownMenuItem
              key={kind}
              onClick={() =>
                downloadTextFile(
                  templateFileName(kind),
                  templateCsv(kind),
                  'text/csv',
                )
              }
            >
              {kindLabel(kind)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function FilesStep({
  draft,
  check,
  options,
}: {
  draft: MoveDraft
  check: MoveCheck | null
  options: MoveOptions
}) {
  const dropRef = useRef<HTMLDivElement>(null)
  const total = draftItemCount(draft.files, draft.attachments)

  const needing = (file: MoveFile) =>
    check?.problems.filter((p) => p.fileId === file.id).length ?? 0

  return (
    <div className="flex flex-col gap-6 px-4 py-6 md:px-6">
      <Notice tone="info" title={t('moveIn.files.noticeTitle')}>
        {t('moveIn.files.noticeBody')}
      </Notice>

      <div className="grid max-w-xl gap-3">
        <Field
          label={t('moveIn.files.source')}
          hint={t('moveIn.files.sourceHint')}
        >
          <Input
            value={draft.source}
            placeholder={t('moveIn.files.sourcePlaceholder')}
            onChange={(e) =>
              updateDraft((d) => ({ ...d, source: e.target.value }))
            }
          />
        </Field>
      </div>

      {draft.files.length + draft.attachments.length > 0 ? (
        <TableBox>
          <Table caption={t('moveIn.steps.files')}>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>{t('moveIn.files.columns.whatItIs')}</TableHead>
                <TableHead>{t('moveIn.files.columns.file')}</TableHead>
                <TableHead align="right">
                  {t('moveIn.files.columns.rows')}
                </TableHead>
                <TableHead>{t('moveIn.files.columns.linksTo')}</TableHead>
                <TableHead>{t('moveIn.files.columns.state')}</TableHead>
                <TableHead>
                  <span className="sr-only">
                    {t('moveIn.files.remove', { file: '' })}
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {draft.files.map((file, i) => {
                const n = needing(file)

                const tone: Tone = !check ? 'draft' : n > 0 ? 'warn' : 'ok'

                return (
                  <TableRow key={file.id}>
                    <TableCell>{i + 1}</TableCell>
                    <TableCell>
                      <Select
                        size="sm"
                        className="min-w-36"
                        aria-label={t('moveIn.files.kindLabel', {
                          file: file.name,
                        })}
                        value={file.kind}
                        onChange={(e) => {
                          if (e.target.value === 'datafiles') {
                            void becomeDataFile(file)

                            return
                          }

                          const kind = MOVE_KINDS.find(
                            (k) => k === e.target.value,
                          )

                          if (!kind) return
                          updateDraft((d) => ({
                            ...d,
                            files: d.files.map((f) =>
                              f.id === file.id ? withKind(f, kind) : f,
                            ),
                          }))
                        }}
                      >
                        {MOVE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {kindLabel(kind)}
                          </option>
                        ))}
                        {file.source ? (
                          <option value="datafiles">
                            {kindLabel('datafiles')}
                          </option>
                        ) : null}
                      </Select>
                    </TableCell>
                    <TableCell>
                      <code className="text-id">{file.name}</code>
                    </TableCell>
                    <TableCell align="right">{rowCount(file)}</TableCell>
                    <TableCell className="text-fg-muted">
                      {linksTo(file)
                        .map((k) => kindLabel(k))
                        .join(', ') || t('moveIn.files.none')}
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
                        label={t('moveIn.files.remove', { file: file.name })}
                        onClick={() =>
                          updateDraft((d) => ({
                            ...d,
                            files: d.files.filter((f) => f.id !== file.id),
                          }))
                        }
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
              <AttachmentRows
                attachments={draft.attachments}
                check={check}
                firstNumber={draft.files.length + 1}
              />
            </TableBody>
          </Table>
        </TableBox>
      ) : null}

      <FileTools hasFiles={draft.files.length > 0} dropRef={dropRef} />

      <div ref={dropRef}>
        <FileDrop
          multiple
          hideDone
          label={t('moveIn.files.dropLabel')}
          hint={t('moveIn.files.dropHint')}
          accept={MOVE_FILE_ACCEPT}
          onFile={async (file) => {
            if (!file) return

            if (isNotebookName(file.name)) {
              const read = await readAttachment(file, 'notebooks')

              updateDraft((d) => ({
                ...d,
                attachments: [...d.attachments, read],
              }))

              return
            }

            const read = await readMoveFile(file)

            updateDraft((d) => ({ ...d, files: [...d.files, read] }))
          }}
        />
      </div>

      {total > MOVE_ITEM_LIMIT ? (
        <Notice tone="warn">
          {t('moveIn.files.tooMany', {
            limit: formatCount(MOVE_ITEM_LIMIT),
            count: formatCount(total),
          })}
        </Notice>
      ) : null}

      {draft.files.length > 0 &&
      needsRoom(draft.files) &&
      !draft.storageRoomId ? (
        <Notice tone="warn">
          {options.rooms.length === 0 && !options.loading
            ? t('moveIn.files.noRooms')
            : t('moveIn.files.needRoom')}
        </Notice>
      ) : null}
      {draft.files.length > 0 &&
      needsProject(draft.files, draft.attachments) &&
      !draft.projectId ? (
        <Notice tone="warn">{t('moveIn.files.needProject')}</Notice>
      ) : null}

      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
        {needsRoom(draft.files) ? (
          <Field
            label={t('moveIn.files.room')}
            hint={t('moveIn.files.roomHint')}
          >
            <Select
              value={draft.storageRoomId ?? ''}
              onChange={(e) =>
                updateDraft((d) => ({
                  ...d,
                  storageRoomId: e.target.value || null,
                }))
              }
            >
              <option value="">{t('moveIn.files.roomNone')}</option>
              {options.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {needsProject(draft.files, draft.attachments) ? (
          <Field label={t('moveIn.files.project')}>
            <Select
              value={draft.projectId ?? ''}
              onChange={(e) =>
                updateDraft((d) => ({
                  ...d,
                  projectId: e.target.value || null,
                }))
              }
            >
              <option value="">{t('moveIn.files.projectNone')}</option>
              {options.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
    </div>
  )
}
