import { HelpText } from './help-text'
import { useCallback, useState } from 'react'
import { z } from 'zod'

import { useFileUpload } from '#/components/reui/use-file-upload'
import type { FileWithPreview } from '#/components/reui/use-file-upload'
import { Button } from './button'
import { Icon } from '#/components/icons'
import { formatFileSize } from '#/lib/format-numbers'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

type FileEntryStatus = 'busy' | 'done' | 'refused' | 'failed'

interface FileEntry {
  readonly id: string
  readonly file: File
  readonly status: FileEntryStatus

  readonly message?: string

  readonly uploaded: boolean
}

export interface FileDropProps {
  readonly label: React.ReactNode

  readonly inputLabel?: string
  readonly hint?: React.ReactNode

  readonly accept?: string

  /** Take several files at once; `onFile` runs once for each. */
  readonly multiple?: boolean

  /** Drop a file from the list once it is taken; failures stay listed. */
  readonly hideDone?: boolean

  readonly validate?: (
    file: File,
  ) => { ok: true } | { ok: false; message: string }
  readonly disabled?: boolean

  readonly disabledReason?: React.ReactNode

  readonly onFile: (file: File | null) => void | Promise<void>
  readonly className?: string
}

function messageOf(cause: unknown): string {
  return cause instanceof Error
    ? cause.message
    : t('settings.uiKit.fileDrop.fileCouldUploaded')
}

function isTransported(handed: void | Promise<void>): handed is Promise<void> {
  return handed !== undefined
}

export function FileDrop({
  label,
  inputLabel,
  hint,
  accept,
  multiple,
  hideDone,
  validate,
  disabled,
  disabledReason,
  onFile,
  className,
}: FileDropProps) {
  const [entries, setEntries] = useState<readonly FileEntry[]>([])

  const patch = useCallback((id: string, changes: Partial<FileEntry>) => {
    setEntries((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, ...changes } : entry,
      ),
    )
  }, [])

  const hand = useCallback(
    async (entry: FileEntry) => {
      const refusal = validate?.(entry.file)

      if (refusal && !refusal.ok) {
        patch(entry.id, { status: 'refused', message: refusal.message })

        return
      }

      const handed = onFile(entry.file)

      if (!isTransported(handed)) {
        patch(entry.id, { status: 'done', message: undefined })

        return
      }

      patch(entry.id, { status: 'busy', message: undefined })

      try {
        await handed
        patch(entry.id, { status: 'done', uploaded: true })
      } catch (cause) {
        patch(entry.id, { status: 'failed', message: messageOf(cause) })
      }
    },
    [onFile, patch, validate],
  )

  const onFilesAdded = useCallback(
    (added: readonly FileWithPreview[]) => {
      const picked = added.flatMap((entry) =>
        entry.file instanceof File
          ? [
              {
                id: entry.id,
                file: entry.file,
                status: 'busy' as const,
                uploaded: false,
              },
            ]
          : [],
      )

      if (picked.length === 0) return

      setEntries(picked)

      for (const entry of picked) void hand(entry)
    },
    [hand],
  )

  const [state, actions] = useFileUpload({ onFilesAdded, multiple })

  const {
    getInputProps,
    openFileDialog,
    removeFile,
    handleDrop,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
  } = actions

  const busy = entries.some((entry) => entry.status === 'busy')
  const off = Boolean(disabled) || busy

  const inputName = inputLabel ?? z.string().safeParse(label).data

  return (
    <div className={cn('grid gap-2', className)}>
      <div
        data-slot="file-drop"
        data-disabled={off ? 'true' : undefined}
        data-dragging={state.isDragging ? 'true' : undefined}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center gap-2 rounded-md border border-dashed border-border bg-surface-muted/20 p-6 text-center',
          state.isDragging && !off && 'border-focus bg-surface-muted',
          off && 'opacity-70',
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-10 items-center justify-center rounded-md bg-surface text-fg-muted shadow-xs"
        >
          <Icon name="upload" className="size-5" />
        </span>
        <span className="text-body font-medium text-fg">{label}</span>
        {hint ? (
          <span className="max-w-[420px] text-label text-fg-muted">
            <HelpText>{hint}</HelpText>
          </span>
        ) : null}
        <Button
          size="sm"
          icon="upload"
          disabled={off}
          aria-haspopup="dialog"
          onClick={openFileDialog}
        >
          {t('settings.uiKit.fileDrop.chooseFile')}
        </Button>
        <input
          {...getInputProps({
            disabled: off,
            'aria-label': inputName,
          })}

          accept={accept}
          className="sr-only"
          tabIndex={-1}
        />
        {off && disabledReason ? (
          <span className="text-label text-fg-muted">{disabledReason}</span>
        ) : null}
      </div>

      {entries.some((entry) => !hideDone || entry.status !== 'done') ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {entries
            .filter((entry) => !hideDone || entry.status !== 'done')
            .map((entry) => {
              const stateWord =
                entry.status === 'busy'
                  ? t('settings.uiKit.fileDrop.uploading')
                  : entry.status === 'done'
                    ? entry.uploaded
                      ? t('settings.uiKit.fileDrop.uploaded')
                      : t('settings.uiKit.fileDrop.selected')
                    : entry.status === 'refused'
                      ? t('settings.uiKit.fileDrop.notUploaded')
                      : t('common.states.failed')

              const failure =
                entry.status === 'refused' || entry.status === 'failed'

              return (
                <li
                  key={entry.id}
                  data-file-id={entry.id}
                  data-file-status={entry.status}

                  className="flex min-w-0 items-start gap-2.5 rounded-md border border-border bg-surface px-3 py-2"
                >
                  <span className="mt-0.5 shrink-0 text-fg-muted">
                    <Icon name="protocol" size={14} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className="m-0 truncate text-body text-fg"
                      title={entry.file.name}
                    >
                      {entry.file.name}
                    </p>
                    <p className="m-0 text-label">
                      <span className="num text-fg-muted">
                        {formatFileSize(entry.file.size)}
                      </span>
                      {' · '}
                      <span
                        role="status"
                        className={
                          failure ? 'text-danger-text' : 'text-fg-muted'
                        }
                      >
                        {entry.message ?? stateWord}
                      </span>
                    </p>
                    {entry.status === 'busy' ? (
                      <div
                        role="progressbar"
                        aria-label={t('settings.uiKit.fileDrop.uploadingAria', {
                          name: entry.file.name,
                        })}
                        className="mt-1.5 h-1 overflow-hidden rounded-full bg-skeleton"
                      >
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-fg-muted" />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {entry.status === 'failed' ? (
                      <Button
                        size="sm"
                        aria-label={t('settings.uiKit.fileDrop.retryAria', {
                          name: entry.file.name,
                        })}
                        onClick={() => void hand(entry)}
                      >
                        {t('common.actions.tryAgain')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={t('settings.uiKit.fileDrop.removeAria', {
                        name: entry.file.name,
                      })}
                      onClick={() => {
                        removeFile(entry.id)
                        setEntries((current) =>
                          current.filter((item) => item.id !== entry.id),
                        )
                        void onFile(null)
                      }}
                    >
                      {t('common.actions.remove')}
                    </Button>
                  </div>
                </li>
              )
            })}
        </ul>
      ) : null}
    </div>
  )
}
