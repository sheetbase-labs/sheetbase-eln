import { useEffect, useMemo, useState } from 'react'

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
} from '#/components/ui/command'
import { Button } from '#/components/ui/button'
import { Chip } from '#/components/ui/chip'
import { Status } from '#/components/ui/status'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { pickerKinds, searchPickerRecords } from './record-picker-data'
import type { PickerItem, PickerKind, PickerResult } from './record-picker-data'

const kindIcon: Record<PickerKind, IconName> = {
  Sample: 'tube',
  Material: 'box',
  Dataset: 'database',
  Experiment: 'flask',
}

const NO_EXCLUDE: string[] = []

const plural: Record<PickerKind, string> = {
  Sample: t('projects.recordPicker.kinds.Sample'),
  Material: t('projects.recordPicker.kinds.Material'),
  Dataset: t('projects.recordPicker.kinds.Dataset'),
  Experiment: t('projects.recordPicker.kinds.Experiment'),
}

export type PickerSearch = (input: {
  q: string
  kinds?: PickerKind[]
}) => Promise<PickerResult>

export type RecordPickerProps = {
  kinds?: PickerKind[]

  allowed?: PickerKind[]

  exclude?: string[]
  multiple?: boolean
  confirmLabel?: (n: number) => string
  onPick: (items: PickerItem[]) => void
  onCancel?: () => void
  autoFocus?: boolean
  className?: string
  search?: PickerSearch
}

export function RecordPicker({
  kinds: initialKinds,
  allowed = pickerKinds,
  exclude = NO_EXCLUDE,
  multiple = false,
  confirmLabel,
  onPick,
  onCancel,
  autoFocus = true,
  className,
  search = searchPickerRecords,
}: RecordPickerProps) {
  const [q, setQ] = useState('')
  const [kinds, setKinds] = useState<PickerKind[]>(initialKinds ?? [])
  const [res, setRes] = useState<PickerResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<PickerItem[]>([])

  const filter = useMemo(
    () => (kinds.length ? kinds : allowed),
    [kinds, allowed],
  )

  useEffect(() => {
    let live = true
    setLoading(true)

    const timer = setTimeout(
      () => {
        void search({ q, kinds: filter }).then(
          (r) => {
            if (live) {
              setRes(r)
              setFailed(false)
              setLoading(false)
            }
          },
          () => {
            if (live) {
              setRes(null)
              setFailed(true)
              setLoading(false)
            }
          },
        )
      },
      q ? 150 : 0,
    )

    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, filter, search])

  const toggleKind = (k: PickerKind | null) =>
    setKinds(k === null ? [] : kinds.length === 1 && kinds[0] === k ? [] : [k])

  const choose = (item: PickerItem) => {
    if (!multiple) {
      onPick([item])

      return
    }

    setPicked((p) =>
      p.some((x) => x.id === item.id)
        ? p.filter((x) => x.id !== item.id)
        : [...p, item],
    )
  }

  const excludedIds = useMemo(() => new Set(exclude), [exclude])

  const groups = groupPickerItems(res, allowed)
  const scope = scopeLabel(kinds, allowed)

  return (
    <Command
      label={t('projects.recordPicker.label')}
      query={q}
      onQueryChange={setQ}
      shouldFilter={false}
      className={cn('min-h-0 flex-1', className)}
    >
      <CommandInput
        placeholder={t('projects.recordPicker.placeholder', { scope })}
        autoFocus={autoFocus}
      />
      {allowed.length > 1 ? (
        <KindChips
          allowed={allowed}
          kinds={kinds}
          res={res}
          onToggle={toggleKind}
        />
      ) : null}
      <CommandList
        label={t('projects.recordPicker.list')}
        className="max-h-[360px] max-md:max-h-none"
      >
        <CommandLoading loading={loading} />
        <PickerGroups
          loading={loading}
          groups={groups}
          excludedIds={excludedIds}
          picked={picked}
          multiple={multiple}
          onChoose={choose}
        />
        <PickerNotice failed={failed} loading={loading} q={q} scope={scope} />
      </CommandList>
      <PickerFooter
        multiple={multiple}
        picked={picked}
        res={res}
        confirmLabel={confirmLabel}
        onCancel={onCancel}
        onLink={onPick}
      />
    </Command>
  )
}

function PickerNotice({
  failed,
  loading,
  q,
  scope,
}: {
  failed: boolean
  loading: boolean
  q: string
  scope: string
}) {
  if (failed && !loading)
    return (
      <p role="alert" className="px-3.5 py-6 text-center text-fg-muted">
        <span className="block font-medium text-fg">
          {t('projects.recordPicker.failed.title')}
        </span>
        {t('projects.recordPicker.failed.body')}
      </p>
    )

  if (failed) return null

  return (
    <CommandEmpty>
      {q ? (
        <>
          <span className="block font-medium text-fg">
            {t('projects.recordPicker.noMatch', { scope, query: q })}
          </span>
          {t('projects.recordPicker.noMatchHint')}
        </>
      ) : (
        t('projects.recordPicker.nothingRecent')
      )}
    </CommandEmpty>
  )
}

function PickerFooter({
  multiple,
  picked,
  res,
  confirmLabel,
  onCancel,
  onLink,
}: {
  multiple: boolean
  picked: PickerItem[]
  res: PickerResult | null
  confirmLabel: ((n: number) => string) | undefined
  onCancel: (() => void) | undefined
  onLink: (items: PickerItem[]) => void
}) {
  if (!multiple)
    return res && !res.recent ? (
      <CommandFooter>
        <span className="num ml-auto">
          {t('projects.recordPicker.found', { count: res.total })}
        </span>
      </CommandFooter>
    ) : null

  const label = confirmLabel
    ? confirmLabel(picked.length)
    : picked.length
      ? t('projects.recordPicker.linkCount', { count: picked.length })
      : t('projects.recordPicker.link')

  return (
    <CommandFooter>
      <span className="ml-auto flex items-center gap-2 max-md:w-full">
        <span className="num max-md:flex-1">
          {picked.length
            ? t('projects.recordPicker.selected', { count: picked.length })
            : t('projects.recordPicker.pickMore')}
        </span>
        {onCancel ? (
          <Button size="sm" onClick={onCancel}>
            {t('common.actions.cancel')}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="primary"
          disabled={!picked.length}
          onClick={() => onLink(picked)}
        >
          {label}
        </Button>
      </span>
    </CommandFooter>
  )
}

function groupPickerItems(
  res: PickerResult | null,
  allowed: PickerKind[],
): Array<{ key: string; items: PickerItem[] }> {
  const items = res?.items ?? []

  if (res?.recent) return [{ key: t('projects.recordPicker.recent'), items }]

  const groups: Array<{ key: string; items: PickerItem[] }> = []

  for (const k of allowed) {
    const grouped = items.filter((i) => i.kind === k)

    if (grouped.length > 0) groups.push({ key: plural[k], items: grouped })
  }

  return groups
}

function scopeLabel(kinds: PickerKind[], allowed: PickerKind[]): string {
  if (kinds.length === 1) return plural[kinds[0]].toLowerCase()

  if (allowed.length === pickerKinds.length)
    return t('projects.recordPicker.records')

  return allowed.map((k) => plural[k].toLowerCase()).join(', ')
}

function KindChips({
  allowed,
  kinds,
  res,
  onToggle,
}: {
  allowed: PickerKind[]
  kinds: PickerKind[]
  res: PickerResult | null
  onToggle: (kind: PickerKind | null) => void
}) {
  return (
    <div
      role="group"
      aria-label={t('projects.recordPicker.type')}
      className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border-subtle px-3.5 py-2 [scrollbar-width:none]"
    >
      <Chip
        variant="toggle"
        pressed={kinds.length === 0}
        onClick={() => onToggle(null)}
      >
        {t('projects.recordPicker.all')}
      </Chip>
      {allowed.map((k) => (
        <Chip
          key={k}
          variant="toggle"
          pressed={kinds.length === 1 && kinds[0] === k}
          onClick={() => onToggle(k)}
          icon={kindIcon[k]}
          count={res && !res.recent ? res.counts[k] : undefined}
        >
          {plural[k]}
        </Chip>
      ))}
    </div>
  )
}

function PickerGroups({
  loading,
  groups,
  excludedIds,
  picked,
  multiple,
  onChoose,
}: {
  loading: boolean
  groups: Array<{ key: string; items: PickerItem[] }>
  excludedIds: Set<string>
  picked: PickerItem[]
  multiple: boolean
  onChoose: (item: PickerItem) => void
}) {
  if (loading) return null

  return (
    <>
      {groups.map((g) => (
        <CommandGroup key={g.key} heading={g.key}>
          {g.items.map((i) => {
            const linked = excludedIds.has(i.id)
            const on = picked.some((p) => p.id === i.id)

            return (
              <CommandItem
                key={i.id}
                value={i.id}
                disabled={linked}
                onSelect={() => onChoose(i)}
                aria-checked={multiple ? on : undefined}
                className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-x-2.5 md:grid-cols-[16px_72px_minmax(0,1fr)_auto]"
              >
                <Icon name={kindIcon[i.kind]} size={14} className="mt-0.5" />
                <span className="mono text-fg-muted max-md:hidden">
                  {i.identifier}
                </span>
                <span className="min-w-0">
                  <span className="block truncate">
                    <span className="mono mr-1.5 text-fg-muted md:hidden">
                      {i.identifier}
                    </span>
                    {i.name}
                  </span>
                  <span className="block truncate text-label text-fg-muted">
                    {i.project}
                    {i.kind === 'Sample' || i.kind === 'Material'
                      ? ''
                      : t('projects.recordPicker.kindSuffix', {
                          kind: i.kind.toLowerCase(),
                        })}
                  </span>
                </span>
                <span className="flex items-center gap-2 pt-px text-label">
                  {linked ? (
                    <span className="text-fg-muted">
                      {t('projects.recordPicker.linked')}
                    </span>
                  ) : (
                    <Status tone={i.status.tone}>{i.status.label}</Status>
                  )}
                  {multiple && !linked ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-4 items-center justify-center rounded-[4px] border border-border-strong bg-surface',
                        on &&
                          'border-primary bg-primary text-on-accent [&_svg]:text-on-accent',
                      )}
                    >
                      {on ? (
                        <Icon name="check" size={12} strokeWidth={2} />
                      ) : null}
                    </span>
                  ) : null}
                </span>
              </CommandItem>
            )
          })}
        </CommandGroup>
      ))}
    </>
  )
}

export function RecordPickerDialog({
  open,
  onOpenChange,
  title,
  ...props
}: RecordPickerProps & {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
}) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      className="w-[min(640px,calc(100vw-32px))]"
    >
      <div className="flex shrink-0 items-center border-b border-border-subtle px-3.5 pb-2 pt-3 max-md:pt-2">
        <span className="flex-1 font-heading text-[15px] font-semibold">
          {title}
        </span>
      </div>
      <RecordPicker
        {...props}
        onCancel={() => onOpenChange(false)}
        onPick={(i) => {
          props.onPick(i)
          onOpenChange(false)
        }}
      />
    </CommandDialog>
  )
}
