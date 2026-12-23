import { t } from '#/copy'
import { Icon } from '#/components/icons'

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
} from '#/components/ui/command'
import { StatusBadge } from '#/components/scientific/status-badge'
import { cn } from '#/lib/utils'
import type { ScientificRecordKind } from '#/lib/scientific-records'
import { KIND_PREFIX } from '#/lib/scientific-records'
import type { NotebookRecord } from '#/lib/notebook-data'

export interface RecordPickerResult {
  id: string
  kind: string
  identifier: string
  title: string
  status: string
  archived: boolean
}

export interface RecordPickerProps {
  kind: ScientificRecordKind

  results: NotebookRecord[]

  loading: boolean

  error?: Error | null

  onSearch: (query: string) => void

  onSelect: (result: RecordPickerResult) => void

  selectedId?: string | null

  includeArchived?: boolean

  searchLabel?: string
  className?: string
}

const KIND_DOMAIN: Record<
  ScientificRecordKind,
  'sample' | 'material' | 'protocol'
> = {
  sample: 'sample',
  material: 'material',
  protocol_template: 'protocol',
}

const KIND_LABEL: Record<ScientificRecordKind, string> = {
  sample: t('notebook.recordPicker.sample'),
  material: t('notebook.recordPicker.material'),
  protocol_template: t('notebook.recordPicker.protocol'),
}

export function RecordPicker({
  kind,
  results,
  loading,
  error,
  onSearch,
  onSelect,
  selectedId,
  includeArchived,
  searchLabel,
  className,
}: RecordPickerProps) {
  const prefix = KIND_PREFIX[kind]

  const label =
    searchLabel ??
    t('notebook.recordPicker.searchLabel', {
      kind: KIND_LABEL[kind],
    })

  const active = results.filter((r) => !r.archivedAt)
  const archived = results.filter((r) => r.archivedAt)

  return (
    <Command
      label={label}
      className={cn('h-full', className)}
      shouldFilter={false}
      loop
    >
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
            className="flex items-start gap-2 px-3 py-4 text-body text-danger-text"
          >
            <Icon
              name="warn"
              size={16}
              className="mt-0.5 shrink-0"
              aria-hidden
            />
            <div>
              <p className="font-medium">
                {t('notebook.recordPicker.loadFailed', {
                  kind: KIND_LABEL[kind].toLowerCase(),
                })}
              </p>
              <p className="text-fg-muted">{error.message}</p>
            </div>
          </div>
        ) : null}

        {!error && !loading && results.length === 0 ? (
          <CommandEmpty>
            {t('notebook.recordPicker.noMatches', {
              kind: KIND_LABEL[kind].toLowerCase(),
            })}
          </CommandEmpty>
        ) : null}

        {active.length > 0 ? (
          <CommandGroup heading={`${KIND_LABEL[kind]}s`}>
            {active.map((record) => (
              <RecordPickerItem
                key={record.id}
                record={record}
                kind={kind}
                selected={record.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </CommandGroup>
        ) : null}

        {includeArchived && archived.length > 0 ? (
          <CommandGroup heading={t('notebook.recordPicker.heading')}>
            {archived.map((record) => (
              <RecordPickerItem
                key={record.id}
                record={record}
                kind={kind}
                selected={record.id === selectedId}
                onSelect={onSelect}
                archived
              />
            ))}
          </CommandGroup>
        ) : null}

        {!error && !loading && results.length === 0 ? (
          <p className="px-3 py-3 text-caption text-fg-muted">
            {t('notebook.recordPicker.identifiersLookLike')}
            <code className="font-mono">
              {t('notebook.recordPicker.identifierExample', { prefix })}
            </code>
            .
          </p>
        ) : null}
      </CommandList>
    </Command>
  )
}

interface RecordPickerItemProps {
  record: NotebookRecord
  kind: ScientificRecordKind
  selected: boolean
  onSelect: (result: RecordPickerResult) => void
  archived?: boolean
}

function RecordPickerItem({
  record,
  kind,
  selected,
  onSelect,
  archived,
}: RecordPickerItemProps) {
  const result: RecordPickerResult = {
    id: record.id,
    kind: record.kind,
    identifier: record.identifier,
    title: record.title,
    status: record.status,
    archived: Boolean(record.archivedAt),
  }

  return (
    <CommandItem
      value={`${record.identifier} ${record.title}`}
      onSelect={() => onSelect(result)}
      aria-selected={selected}
      className={cn(archived && 'opacity-60')}
    >
      <div className="flex w-full items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-caption text-fg-muted">
              {record.identifier}
            </span>
            {archived ? (
              <span className="text-caption text-fg-muted">
                {t('notebook.recordPicker.heading')}
              </span>
            ) : null}
          </div>
          <p className="truncate text-body font-medium">{record.title}</p>
        </div>
        <StatusBadge
          status={record.status}
          domain={KIND_DOMAIN[kind]}
          size="sm"
        />
      </div>
    </CommandItem>
  )
}
