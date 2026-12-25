import { t } from '#/copy'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'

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
import { Chip } from '#/components/ui/chip'
import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { filterPickerOptions } from './entity-picker-filter'
import { ChoiceCheckbox } from '#/components/ui/choice'
import { Card } from '#/components/ui/card'

function articleFor(noun: string): string {
  return /^[aeiou]/i.test(noun) ? 'an' : 'a'
}

export interface PickerOption {
  id: string
  label: string

  identifier?: string

  icon?: IconName

  detail?: string
  status?: { tone: Tone; label: string }

  facets?: Record<string, string>

  group?: string

  keywords?: string[]
  disabled?: boolean

  disabledReason?: string
}

export interface PickerFacet {
  key: string

  label: string
}

export interface PickerSearchResult {
  options: PickerOption[]

  recent?: boolean

  total?: number
}

const RENDER_CAP = 100

const NO_OPTIONS: PickerOption[] = []

const norm = (s: string) => s.toLowerCase()

const humanise = (key: string) => {
  const text = key.replace(/[_-]+/g, ' ').trim()

  return text.charAt(0).toUpperCase() + text.slice(1)
}

type FilterField = {
  key: string
  label: string
  values: [string, number][]
}

function ValueList({
  field,
  selected,
  onToggle,
}: {
  field: FilterField
  selected: string[]
  onToggle: (v: string) => void
}) {
  const [vq, setVq] = useState('')
  const chosen = new Set(selected)

  const shown = field.values.filter(([v]) => norm(v).indexOf(norm(vq)) !== -1)

  return (
    <div className="flex w-[260px] max-w-[calc(100vw-32px)] flex-col">
      {field.values.length > 8 ? (
        <input
          autoFocus
          value={vq}
          onChange={(e) => setVq(e.target.value)}
          placeholder={t('notebook.entityPicker.placeholder', {
            label: field.label.toLowerCase(),
          })}
          aria-label={t('notebook.entityPicker.placeholder', {
            label: field.label.toLowerCase(),
          })}
          className="m-1.5 h-7 rounded-md border border-border bg-surface px-2 text-label outline-none focus-visible:outline-2 focus-visible:outline-focus"
        />
      ) : null}
      <div className="max-h-[260px] overflow-auto p-1">
        {shown.map(([v, n]) => (
          <ChoiceCheckbox
            key={v}
            variant="plain"
            className="min-h-8 items-center rounded-md px-2 hover:bg-surface-hover max-md:min-h-11 [&>span]:flex-1"
            checked={chosen.has(v)}
            onCheckedChange={() => onToggle(v)}
            title={
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{v}</span>
                <span className="num text-label text-fg-muted">{n}</span>
              </span>
            }
          />
        ))}
        {!shown.length ? (
          <p className="m-0 px-2 py-3 text-label text-fg-muted">
            {t('notebook.entityPicker.noMatches')}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function FilterChip({
  field,
  selected,
  onToggle,
  onRemove,
}: {
  field: FilterField
  selected: string[]
  onToggle: (v: string) => void
  onRemove: () => void
}) {
  return (
    <span className="inline-flex h-7 items-center rounded-md border border-selection-border bg-selection pl-2 pr-0.5 text-label max-md:h-9">
      <Popover>
        <PopoverTrigger
          className="cursor-pointer border-0 bg-transparent p-0 text-label text-fg"
          aria-label={t('notebook.entityPicker.ariaLabel', {
            label: field.label,
          })}
        >
          <span className="text-fg-muted">{field.label}:</span>{' '}
          <span className="font-medium">
            {selected.length > 2
              ? `${selected.slice(0, 2).join(', ')} +${selected.length - 2}`
              : selected.join(', ')}
          </span>
        </PopoverTrigger>
        <PopoverContent align="start">
          <ValueList field={field} selected={selected} onToggle={onToggle} />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={t('notebook.entityPicker.removeFilterLabelAriaLabel', {
          label: field.label,
        })}
        onClick={onRemove}
        className="ml-1 inline-flex size-[18px] cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"
      >
        <Icon name="x" size={10} />
      </button>
    </span>
  )
}

function AddFilter({
  fields,
  hasActive,
  onToggle,
}: {
  fields: FilterField[]
  hasActive: boolean
  onToggle: (key: string, v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [field, setField] = useState<FilterField | null>(null)

  if (!fields.length) return null

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)

        if (!o) setField(null)
      }}
    >
      <PopoverTrigger
        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-dashed border-border bg-transparent px-2 text-label text-fg-muted hover:bg-surface-hover hover:text-fg max-md:h-9"
        aria-label={t('notebook.entityPicker.addAFilterAriaLabel')}
      >
        <Icon name="plus" size={12} />
        {hasActive
          ? t('common.actions.filter')
          : t('notebook.entityPicker.addFilter')}
      </PopoverTrigger>
      <PopoverContent align="start">
        {field ? (
          <div>
            <button
              type="button"
              onClick={() => setField(null)}
              className="flex w-full cursor-pointer items-center gap-1.5 border-0 border-b border-border-subtle bg-transparent px-2.5 py-2 text-left text-label font-medium text-fg"
            >
              <Icon name="chevronRight" size={12} className="rotate-180" />
              {field.label}
            </button>
            <ValueList
              field={field}
              selected={[]}
              onToggle={(v) => {
                onToggle(field.key, v)
                setOpen(false)
                setField(null)
              }}
            />
          </div>
        ) : (
          <div className="flex w-[220px] flex-col p-1">
            {fields.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setField(f)}
                className="flex min-h-8 cursor-pointer items-center justify-between rounded-md border-0 bg-transparent px-2 text-left text-body hover:bg-surface-hover max-md:min-h-11"
              >
                {f.label}
                <Icon name="chevronRight" size={12} />
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function PickerFilterBar({
  fields,
  activeFields,
  active,
  anyFilter,
  onToggle,
  onClearField,
  onClearAll,
}: {
  fields: FilterField[]
  activeFields: FilterField[]
  active: Record<string, string[]>
  anyFilter: boolean
  onToggle: (key: string, value: string) => void
  onClearField: (key: string) => void
  onClearAll: () => void
}) {
  if (!fields.length) return null

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle px-3.5 py-2">
      {activeFields.map((field) => (
        <FilterChip
          key={field.key}
          field={field}
          selected={active[field.key]}
          onToggle={(value) => onToggle(field.key, value)}
          onRemove={() => onClearField(field.key)}
        />
      ))}
      <AddFilter
        fields={fields.filter((field) => !(field.key in active))}
        hasActive={anyFilter}
        onToggle={onToggle}
      />
      {anyFilter ? (
        <button
          type="button"
          className="cursor-pointer text-label text-fg-muted hover:text-fg"
          onClick={onClearAll}
        >
          {t('notebook.entityPicker.clearAll')}
        </button>
      ) : null}
    </div>
  )
}

function PickerItem({
  option,
  chosen,
  multiple,
  onChoose,
}: {
  option: PickerOption
  chosen: boolean
  multiple: boolean | undefined
  onChoose: (option: PickerOption) => void
}) {
  return (
    <CommandItem
      value={option.id}
      disabled={option.disabled}
      onSelect={() => onChoose(option)}
      data-option-id={option.id}
      aria-checked={multiple ? chosen : undefined}
      className={cn(
        'grid items-start gap-x-2.5',
        option.icon
          ? 'grid-cols-[16px_minmax(0,1fr)_auto]'
          : 'grid-cols-[minmax(0,1fr)_auto]',
      )}
    >
      {option.icon ? (
        <Icon name={option.icon} size={14} className="mt-0.5 text-fg-muted" />
      ) : null}
      <span className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-2">
          {option.identifier ? (
            <span className="mono shrink-0 text-fg-muted">
              {option.identifier}
            </span>
          ) : null}
          <span className="truncate">{option.label}</span>
        </span>
        {option.detail ? (
          <span className="block truncate text-label text-fg-muted">
            {option.detail}
          </span>
        ) : null}
      </span>
      <span className="flex items-center gap-2 pt-px text-label">
        {option.disabled && option.disabledReason ? (
          <span className="text-fg-muted">{option.disabledReason}</span>
        ) : option.status ? (
          <Status tone={option.status.tone}>{option.status.label}</Status>
        ) : null}
        {multiple ? (
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-4 items-center justify-center rounded-sm border border-border-strong bg-surface',
              chosen &&
                'border-primary bg-primary text-on-accent [&_svg]:text-on-accent',
            )}
          >
            {chosen ? <Icon name="check" size={12} strokeWidth={2} /> : null}
          </span>
        ) : chosen ? (
          <Icon
            name="check"
            size={14}
            strokeWidth={2}
            aria-label={t('notebook.entityPicker.chosenAriaLabel')}
          />
        ) : null}
      </span>
    </CommandItem>
  )
}

function PickerEmpty({
  q,
  anyFilter,
  noun,
  onClearFilters,
}: {
  q: string
  anyFilter: boolean
  noun: string
  onClearFilters: () => void
}) {
  return (
    <CommandEmpty>
      {q || anyFilter ? (
        <>
          <span className="block font-medium text-fg">
            {q
              ? t('notebook.entityPicker.noMatchesForQuery', { noun, query: q })
              : t('notebook.entityPicker.noMatchesForFilters', { noun })}
          </span>
          {anyFilter ? (
            <button
              type="button"
              className="mt-1 cursor-pointer text-link underline"
              onClick={onClearFilters}
            >
              {t('notebook.entityPicker.clearFilters')}
            </button>
          ) : (
            t('notebook.entityPicker.tryAnIdOr')
          )}
        </>
      ) : (
        t('notebook.entityPicker.noNounSYet', { noun })
      )}
    </CommandEmpty>
  )
}

function PickerResults({
  noun,
  loading,
  failed,
  q,
  anyFilter,
  clearLabel,
  value,
  multiple,
  picked,
  groups,
  footerOption,
  onPick,
  onChoose,
  onClearFilters,
}: {
  noun: string
  loading: boolean
  failed: boolean
  q: string
  anyFilter: boolean
  clearLabel: string | undefined
  value: string | undefined
  multiple: boolean | undefined
  picked: Map<string, PickerOption | null>
  groups: { key: string; items: PickerOption[] }[]
  footerOption: PickerOption | undefined
  onPick: (id: string, option: PickerOption | null) => void
  onChoose: (option: PickerOption) => void
  onClearFilters: () => void
}) {
  const renderItem = (option: PickerOption) => (
    <PickerItem
      key={option.id}
      option={option}
      chosen={multiple ? picked.has(option.id) : option.id === value}
      multiple={multiple}
      onChoose={onChoose}
    />
  )

  return (
    <CommandList label={`${noun}s`} className="max-h-[420px] max-md:max-h-none">
      <CommandLoading loading={loading} />
      {!loading ? (
        <>
          {clearLabel && !q && !anyFilter ? (
            <CommandGroup>
              <CommandItem
                value="__clear"
                onSelect={() => onPick('', null)}
                className={cn(value === '' && 'font-medium')}
              >
                <span className="flex-1">{clearLabel}</span>
                {value === '' ? (
                  <Icon name="check" size={14} strokeWidth={2} />
                ) : null}
              </CommandItem>
            </CommandGroup>
          ) : null}
          {groups.map((group) => (
            <CommandGroup
              key={group.key || 'all'}
              heading={group.key || undefined}
            >
              {group.items.map((option) => renderItem(option))}
            </CommandGroup>
          ))}
          {footerOption ? renderItem(footerOption) : null}
        </>
      ) : null}
      {failed && !loading ? (
        <p role="alert" className="px-3.5 py-6 text-center text-fg-muted">
          <span className="block font-medium text-fg">
            {t('notebook.entityPicker.searchFailed')}
          </span>
          {t('notebook.entityPicker.checkYourConnectionAnd')}
        </p>
      ) : null}
      {!failed ? (
        <PickerEmpty
          q={q}
          anyFilter={anyFilter}
          noun={noun}
          onClearFilters={onClearFilters}
        />
      ) : null}
    </CommandList>
  )
}

function totalText({
  total,
  visibleCount,
  recent,
  search,
  q,
  noun,
}: {
  total: number
  visibleCount: number
  recent: boolean | undefined
  search: boolean
  q: string
  noun: string
}) {
  if (recent && search && !q)
    return t('notebook.entityPicker.recentTypeToSearch')

  if (total > visibleCount)
    return t('notebook.entityPicker.showingCountOfTotal', {
      count: visibleCount,
      total,
    })

  return t(
    total === 1
      ? 'notebook.entityPicker.totalOne'
      : 'notebook.entityPicker.totalMany',
    { total, noun },
  )
}

function confirmText(
  count: number,
  confirmLabel: ((count: number) => string) | undefined,
) {
  if (confirmLabel) return confirmLabel(count)

  if (count) return t('notebook.entityPicker.addSize', { size: count })

  return t('common.actions.done')
}

function PickerPickSummary({
  picked,
  confirmLabel,
  onCancel,
  onPickMany,
}: {
  picked: Map<string, PickerOption | null>
  confirmLabel: ((count: number) => string) | undefined
  onCancel: (() => void) | undefined
  onPickMany: ((ids: string[], options: PickerOption[]) => void) | undefined
}) {
  return (
    <span className="ml-auto flex items-center gap-2 max-md:w-full">
      <span className="num max-md:flex-1">
        {picked.size
          ? t('common.counts.selected', { count: picked.size })
          : t('notebook.entityPicker.pickOneOrMore')}
      </span>
      {onCancel ? (
        <Button size="sm" onClick={onCancel}>
          {t('common.actions.cancel')}
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="primary"
        onClick={() =>
          onPickMany?.(
            [...picked.keys()],
            [...picked.values()].filter((option): option is PickerOption =>
              Boolean(option),
            ),
          )
        }
      >
        {confirmText(picked.size, confirmLabel)}
      </Button>
    </span>
  )
}

function PickerFooter({
  multiple,
  picked,
  total,
  visibleCount,
  recent,
  search,
  q,
  noun,
  confirmLabel,
  onCancel,
  onPickMany,
}: {
  multiple: boolean | undefined
  picked: Map<string, PickerOption | null>
  total: number
  visibleCount: number
  recent: boolean | undefined
  search: ((query: string) => Promise<PickerSearchResult>) | undefined
  q: string
  noun: string
  confirmLabel: ((count: number) => string) | undefined
  onCancel: (() => void) | undefined
  onPickMany: ((ids: string[], options: PickerOption[]) => void) | undefined
}) {
  return (
    <CommandFooter>
      <span className={cn('num', !multiple && 'ml-auto')}>
        {totalText({
          total,
          visibleCount,
          recent,
          search: Boolean(search),
          q,
          noun,
        })}
      </span>
      {multiple ? (
        <PickerPickSummary
          picked={picked}
          confirmLabel={confirmLabel}
          onCancel={onCancel}
          onPickMany={onPickMany}
        />
      ) : null}
    </CommandFooter>
  )
}

function facetValues(options: PickerOption[], key: string) {
  const counts = new Map<string, number>()

  for (const o of options) {
    const v = o.facets?.[key]

    if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  }

  return [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )
}

export type EntityPickerDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus?: RefObject<HTMLElement | null>

  title: string

  noun: string

  options?: PickerOption[]

  search?: (query: string) => Promise<PickerSearchResult>
  facets?: PickerFacet[]

  value?: string

  clearLabel?: string

  footerOption?: PickerOption
  loading?: boolean
  onPick: (id: string, option: PickerOption | null) => void

  multiple?: boolean
  values?: string[]
  confirmLabel?: (n: number) => string
  onPickMany?: (ids: string[], options: PickerOption[]) => void
}

export function EntityPickerDialog({
  open,
  onOpenChange,
  finalFocus,
  title,
  noun,
  options = NO_OPTIONS,
  search,
  facets = [],
  value,
  clearLabel,
  footerOption,
  loading: loadingProp,
  onPick,
  multiple,
  values,
  confirmLabel,
  onPickMany,
}: EntityPickerDialogProps) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      finalFocus={finalFocus}
      className="top-[8vh] w-[min(720px,calc(100vw-32px))] max-h-[84vh]"
    >
      <div className="flex shrink-0 items-center border-b border-border-subtle px-3.5 pb-2 pt-3 max-md:pt-2">
        <span className="flex-1 text-heading">{title}</span>
      </div>
      {open ? (
        <EntityPicker
          noun={noun}
          options={options}
          search={search}
          facets={facets}
          value={value}
          clearLabel={clearLabel}
          footerOption={footerOption}
          loading={loadingProp}
          multiple={multiple}
          values={values}
          confirmLabel={confirmLabel}
          onCancel={() => onOpenChange(false)}
          onPickMany={(ids, opts) => {
            onPickMany?.(ids, opts)
            onOpenChange(false)
          }}
          onPick={(id, option) => {
            onPick(id, option)
            onOpenChange(false)
          }}
        />
      ) : null}
    </CommandDialog>
  )
}

function EntityPicker({
  noun,
  options: localOptions = NO_OPTIONS,
  search,
  facets = [],
  value,
  clearLabel,
  footerOption,
  loading: loadingProp,
  onPick,
  multiple,
  values = [],
  confirmLabel,
  onPickMany,
  onCancel,
}: Omit<
  EntityPickerDialogProps,
  'open' | 'onOpenChange' | 'finalFocus' | 'title'
> & {
  onCancel?: () => void
}) {
  const [q, setQ] = useState('')

  const [picked, setPicked] = useState<Map<string, PickerOption | null>>(
    () =>
      new Map(
        values.map((id) => [id, localOptions.find((o) => o.id === id) ?? null]),
      ),
  )

  const [active, setActive] = useState<Record<string, string[]>>({})
  const [remote, setRemote] = useState<PickerSearchResult | null>(null)
  const [busy, setBusy] = useState(Boolean(search))
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!search) return
    let live = true
    setBusy(true)

    const timer = setTimeout(
      () => {
        void search(q).then(
          (r) => {
            if (!live) return
            setRemote(r)
            setFailed(false)
            setBusy(false)
          },
          () => {
            if (!live) return
            setRemote(null)
            setFailed(true)
            setBusy(false)
          },
        )
      },
      q ? 150 : 0,
    )

    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, search])

  const pool = search ? (remote?.options ?? NO_OPTIONS) : localOptions

  const fieldKeys = [
    ...facets.map((f) => f.key),
    ...[...new Set(pool.flatMap((o) => Object.keys(o.facets ?? {})))].filter(
      (k) => !facets.some((f) => f.key === k),
    ),
  ]

  const mappedFields = fieldKeys.map((key) => ({
    key,
    label: facets.find((f) => f.key === key)?.label ?? humanise(key),
    values: facetValues(pool, key),
  }))

  const fields = mappedFields.filter(
    (field) => field.values.length > 1 || field.key in active,
  )

  const activeFields = fields.filter((field) => field.key in active)

  const matched = useMemo(
    () =>
      search
        ? filterPickerOptions(pool, '', active)
        : filterPickerOptions(pool, q, active),

    [pool, q, active, search],
  )

  const visible = matched.slice(0, RENDER_CAP)
  const total = search ? (remote?.total ?? matched.length) : matched.length
  const loading = (search ? busy : false) || Boolean(loadingProp)

  const groups = useMemo(() => {
    const out: { key: string; items: PickerOption[] }[] = []

    const heading = (o: PickerOption) =>
      o.group ??
      (remote?.recent && search ? t('notebook.entityPicker.recent') : '')

    for (const o of visible) {
      const key = heading(o)
      const g = out.find((x) => x.key === key)

      if (g) g.items.push(o)
      else out.push({ key, items: [o] })
    }

    return out
  }, [visible, remote?.recent, search])

  const toggle = (key: string, v: string) =>
    setActive((a) => {
      const next = { ...a }
      const cur = next[key] ?? []
      const vals = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]

      if (vals.length) next[key] = vals
      else delete next[key]

      return next
    })

  const clearField = (key: string) =>
    setActive((a) => {
      const next = { ...a }
      delete next[key]

      return next
    })

  const anyFilter = Object.keys(active).length > 0

  const choose = (o: PickerOption) => {
    if (!multiple) {
      onPick(o.id, o)

      return
    }

    setPicked((p) => {
      const next = new Map(p)

      if (next.has(o.id)) next.delete(o.id)
      else next.set(o.id, o)

      return next
    })
  }

  return (
    <Command
      label={t('notebook.entityPicker.label', {
        article: articleFor(noun),
        noun,
      })}
      query={q}
      onQueryChange={setQ}
      shouldFilter={false}
      loading={loading}
      className="min-h-0 flex-1"
    >
      <CommandInput
        placeholder={t(
          search || pool.some((option) => option.identifier)
            ? 'notebook.entityPicker.searchNounSByPlaceholder'
            : 'notebook.entityPicker.searchNounSPlaceholder',
          { noun },
        )}
        aria-label={t('notebook.entityPicker.searchNounSAriaLabel', { noun })}
      />
      <PickerFilterBar
        fields={fields}
        activeFields={activeFields}
        active={active}
        anyFilter={anyFilter}
        onToggle={toggle}
        onClearField={clearField}
        onClearAll={() => setActive({})}
      />
      <PickerResults
        noun={noun}
        loading={loading}
        failed={failed}
        q={q}
        anyFilter={anyFilter}
        clearLabel={clearLabel}
        value={value}
        multiple={multiple}
        picked={picked}
        groups={groups}
        footerOption={footerOption}
        onPick={onPick}
        onChoose={choose}
        onClearFilters={() => setActive({})}
      />
      <PickerFooter
        multiple={multiple}
        picked={picked}
        total={total}
        visibleCount={visible.length}
        recent={remote?.recent}
        search={search}
        q={q}
        noun={noun}
        confirmLabel={confirmLabel}
        onCancel={onCancel}
        onPickMany={onPickMany}
      />
    </Command>
  )
}

const sizes = {
  md: 'h-[30px] max-md:h-10 text-body',
  sm: 'h-[26px] max-md:h-8 text-label',
} as const

function ChosenMark({
  option: selectedOption,
  size,
}: {
  option: PickerOption
  size: keyof typeof sizes
}) {
  return (
    <>
      {selectedOption.icon ? (
        <Icon
          name={selectedOption.icon}
          size={size === 'sm' ? 12 : 14}
          className="shrink-0 text-fg-muted"
        />
      ) : null}
      {selectedOption.identifier ? (
        <span className="mono shrink-0 text-fg-muted">
          {selectedOption.identifier}
        </span>
      ) : null}
    </>
  )
}

export type PickerSelectProps = Omit<
  EntityPickerDialogProps,
  'open' | 'onOpenChange' | 'finalFocus' | 'title' | 'onPick' | 'value'
> & {
  value: string
  onChange: (id: string, option: PickerOption | null) => void

  title?: string

  placeholder?: string

  selected?: PickerOption | null
  disabled?: boolean
  invalid?: boolean
  size?: keyof typeof sizes
  className?: string
  id?: string
  'aria-label'?: string
}

export function PickerSelect({
  value,
  onChange,
  title,
  placeholder,
  selected,
  disabled,
  invalid,
  size = 'md',
  className,
  id,
  'aria-label': ariaLabel,
  clearLabel,
  ...picker
}: PickerSelectProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  const current =
    selected ??
    picker.options?.find((o) => o.id === value) ??
    (picker.footerOption?.id === value ? picker.footerOption : undefined)

  const empty = !value || !current

  const text = current
    ? current.label
    : value === '' && clearLabel
      ? clearLabel
      : (placeholder ??
        t('notebook.entityPicker.chooseANoun', {
          article: articleFor(picker.noun),
          noun: picker.noun,
        }))

  return (
    <>
      <button
        ref={trigger}
        type="button"
        id={id}
        data-slot="picker-select"
        data-value={value || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={cn(
          'relative flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface pl-2 pr-7 text-left text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger aria-invalid:shadow-[0_0_0_1px_var(--danger)] disabled:cursor-default disabled:bg-surface-disabled disabled:text-fg-muted',
          sizes[size],
          className,
        )}
      >
        {current ? <ChosenMark option={current} size={size} /> : null}
        <span className={cn('min-w-0 truncate', empty && 'text-fg-muted')}>
          {text}
        </span>
        <Icon
          name="chevronDown"
          size={size === 'sm' ? 12 : 14}
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted"
        />
      </button>
      <EntityPickerDialog
        {...picker}
        clearLabel={clearLabel}
        open={open}
        onOpenChange={setOpen}
        finalFocus={trigger}
        title={
          title ??
          t('notebook.entityPicker.label', {
            article: articleFor(picker.noun),
            noun: picker.noun,
          })
        }
        value={value}
        onPick={onChange}
      />
    </>
  )
}

export type PickerMultiSelectProps = Omit<
  EntityPickerDialogProps,
  | 'open'
  | 'onOpenChange'
  | 'title'
  | 'onPick'
  | 'value'
  | 'multiple'
  | 'values'
  | 'onPickMany'
> & {
  values: string[]
  onChange: (ids: string[], options: PickerOption[]) => void
  title?: string
  placeholder?: string

  selected?: PickerOption[]
  disabled?: boolean
  invalid?: boolean
  size?: keyof typeof sizes
  className?: string
  id?: string
  'aria-label'?: string
}

export function PickerMultiSelect({
  values,
  onChange,
  title,
  placeholder,
  selected,
  disabled,
  invalid,
  size: _size = 'md',
  className,
  id,
  'aria-label': ariaLabel,
  ...picker
}: PickerMultiSelectProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const known = new Map<string, PickerOption>()

  for (const o of [...(picker.options ?? []), ...(selected ?? [])])
    known.set(o.id, o)
  const chosen = values.map((v) => known.get(v) ?? { id: v, label: v })

  const remove = (removed: string) => {
    const ids = values.filter((v) => v !== removed)
    onChange(
      ids,
      ids.map((v) => known.get(v)).filter((o): o is PickerOption => !!o),
    )
  }

  return (
    <>
      <Card
        padding="none"
        className={cn(
          'flex min-h-[30px] w-full min-w-0 flex-wrap items-center gap-1.5 rounded-md p-1 pl-1.5 aria-invalid:border-danger',
          disabled && 'bg-surface-disabled',
          className,
        )}
        aria-invalid={invalid || undefined}
      >
        {chosen.map((o) => (
          <Chip
            key={o.id}
            variant="remove"
            removeLabel={t('notebook.entityPicker.removeLabel', {
              label: o.label,
            })}
            onRemove={disabled ? undefined : () => remove(o.id)}
          >
            {o.identifier ? (
              <span className="mono text-fg-muted">{o.identifier}</span>
            ) : null}
            {o.label}
          </Chip>
        ))}
        <button
          ref={trigger}
          type="button"
          id={id}
          data-slot="picker-select"
          aria-haspopup="dialog"
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={() => setOpen(true)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-label text-fg-muted hover:bg-surface-hover hover:text-fg disabled:cursor-default"
        >
          <Icon name="plus" size={12} />
          {chosen.length
            ? t('common.actions.add')
            : (placeholder ??
              t('notebook.entityPicker.chooseNounS', { noun: picker.noun }))}
        </button>
      </Card>
      <EntityPickerDialog
        {...picker}
        open={open}
        onOpenChange={setOpen}
        finalFocus={trigger}
        title={title ?? t('notebook.entityPicker.title', { noun: picker.noun })}
        multiple
        values={values}
        onPick={() => undefined}
        onPickMany={onChange}
      />
    </>
  )
}
