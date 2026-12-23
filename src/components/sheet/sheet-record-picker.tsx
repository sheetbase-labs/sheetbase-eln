import { t } from '#/copy'
import { Icon } from '#/components/icons'

import { RecordPicker } from '#/components/scientific/record-picker'
import type { RecordPickerResult } from '#/components/scientific/record-picker'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
} from '#/components/ui/command'
import type { NotebookRecord } from '#/lib/notebook-data'
import { sheetRecordPickerKind } from './sheet-record-picker-helpers'

export function SheetRecordPicker({
  modelKey,
  results,
  loading,
  error,
  onSearch,
  onSelect,
  selectedId,
  includeArchived,
}: {
  modelKey: string
  results: NotebookRecord[]
  loading: boolean
  error?: Error | null
  onSearch: (query: string) => void
  onSelect: (result: RecordPickerResult) => void
  selectedId?: string | null
  includeArchived?: boolean
}) {
  const kind = sheetRecordPickerKind(modelKey)

  if (kind) {
    return (
      <RecordPicker
        kind={kind}
        results={results}
        loading={loading}
        error={error}
        onSearch={onSearch}
        onSelect={onSelect}
        selectedId={selectedId}
        includeArchived={includeArchived}
        searchLabel={t('notebook.sheetRecordPicker.searchKindRecordsBy', {
          kind,
        })}
      />
    )
  }

  const label = t('notebook.sheetRecordPicker.searchModelkeyRecordsBy', {
    modelKey,
  })

  const visible = includeArchived
    ? results
    : results.filter((record) => !record.archivedAt)

  return (
    <Command label={label} shouldFilter={false} loop>
      <CommandInput
        placeholder={label}
        onValueChange={onSearch}
        aria-label={label}
        icon="search"
      />
      <CommandList>
        <CommandLoading loading={loading} />
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 px-3 py-4 text-prose text-danger-text"
          >
            <Icon
              name="warn"
              size={16}
              className="mt-0.5 shrink-0"
              aria-hidden
            />
            {error.message}
          </div>
        ) : null}
        {!error && !loading && visible.length === 0 ? (
          <CommandEmpty>
            {t('notebook.sheetRecordPicker.noModelkeyRecordsMatch', {
              modelKey,
            })}
          </CommandEmpty>
        ) : null}
        {visible.length > 0 ? (
          <CommandGroup heading={modelKey}>
            {visible.map((record) => (
              <CommandItem
                key={record.id}
                value={`${record.identifier} ${record.title}`}
                onSelect={() =>
                  onSelect({
                    id: record.id,
                    kind: record.kind,
                    identifier: record.identifier,
                    title: record.title,
                    status: record.status,
                    archived: Boolean(record.archivedAt),
                  })
                }
                aria-selected={record.id === selectedId}
              >
                <div className="min-w-0">
                  <span className="font-mono text-caption text-fg-muted">
                    {record.identifier}
                  </span>
                  <p className="truncate text-prose font-medium">
                    {record.title}
                  </p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </Command>
  )
}
