import { useEffect, useMemo, useRef, useState } from 'react'
import { usePlatform } from '#/lib/use-platform'
import { formatShortcut } from '#/lib/shortcuts'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

import { Button } from '#/components/ui/button'
import { Chip } from '#/components/ui/chip'
import {
  Command,
  CommandDialog,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command'
import { Kbd } from '#/components/ui/kbd'
import { Select } from '#/components/ui/select'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { usePaletteActions } from './use-palette-actions'
import { usePaletteSearch } from './use-palette-search'
import { Highlight } from './highlight'
import { goToCommands, matchCommands, newCommands } from './palette-commands'
import type { PaletteCommand } from './palette-commands'
import {
  searchResultContext,
  searchResultLabel,
  searchResultParentLine,
} from './result-text'
import {
  contextualSearchActions,
  filterBySearchScope,
  groupSearchResults,
  rankByTier,
  searchResultGroup,
  searchResultGroupLabel,
  SEARCH_SCOPE_ALL,
} from '#/lib/search'
import type { SearchResult, SearchResultGroup } from '#/lib/search'
import { rich, t } from '#/copy'
import { Field } from '#/components/ui/input'
import { Badge } from '#/components/ui/badge'
import { Notice } from '#/components/ui/alert'

const MAX_PER_GROUP = 3

const GROUP_ICONS: Record<SearchResultGroup, IconName> = {
  Samples: 'beaker',
  'Sheet and dataset rows': 'table',
  'Notebook text and comments': 'comment',
  Records: 'box',
  Projects: 'folder',
  Pipelines: 'pipeline',
  Analyses: 'chart',
  Files: 'download',
  Templates: 'template',
  Instruments: 'scan',
  Bookings: 'calendar',
  Storage: 'archive',
  People: 'user',
  Clients: 'user',
  Deviations: 'warn',
  'Plate designs': 'schema',
  Parsers: 'code',
  Shipments: 'move',
}

const SUGGESTION_KIND_LABELS = {
  sample: t('projects.searchPalette.kinds.sample'),
  material: t('projects.searchPalette.kinds.material'),
  experiment: t('projects.searchPalette.kinds.experiment'),
  protocol_template: t('projects.searchPalette.kinds.protocol'),
  report: t('projects.searchPalette.kinds.report'),
  study: t('projects.searchPalette.kinds.study'),
  file: t('projects.searchPalette.kinds.file'),
}

const resultKey = (result: SearchResult) =>
  `${result.resultType}-${result.recordId}`

const optionRow =
  'group grid grid-cols-[20px_1fr_auto] items-start gap-2.5 rounded-md px-2.5 py-1.5 text-body max-md:min-h-12 max-md:py-2'

const optionHint = 'hidden group-aria-selected:inline-flex'

const MAX_TYPED_COMMANDS = 4

function usePaletteController({
  open: openProp,
  onOpenChange,
  initialQuery = '',
  role,
  pathname,
}: {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  initialQuery?: string

  role?: string | null

  pathname?: string
}) {
  const platform = usePlatform()
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState

  const {
    q,
    setQ,
    scope,
    setScope,
    archived,
    setArchived,
    res,
    typed,
    error,
    searching,
    suggestion,
    projects,
    reset,
    runSearch,
  } = usePaletteSearch({ open, initialQuery })

  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  const setOpen = (o: boolean) => {
    onOpenChange?.(o)

    if (openProp === undefined) setOpenState(o)

    if (!o) reset()
  }

  useEffect(() => {
    if (open) {
      const el = document.activeElement
      restoreFocusRef.current =
        el instanceof HTMLElement && el !== inputRef.current ? el : null
      inputRef.current?.focus()
    } else {
      restoreFocusRef.current?.focus()
    }
  }, [open])

  const items = useMemo(() => res ?? [], [res])

  const scopeLabel =
    scope === SEARCH_SCOPE_ALL ? null : (projects.data?.get(scope) ?? null)

  const scoped = useMemo(
    () =>
      filterBySearchScope(
        items,
        scope === SEARCH_SCOPE_ALL ? undefined : scope,
      ),
    [items, scope],
  )

  const buckets = useMemo(() => {
    const ranked = rankByTier(scoped, (typed ? typed.q : q).trim())
    const grouped = groupSearchResults(ranked, MAX_PER_GROUP)
    const sectionAt = new Map<SearchResultGroup, number>()
    ranked.forEach((result, index) => {
      const group = searchResultGroup(result)

      if (!sectionAt.has(group)) sectionAt.set(group, index)
    })

    return [...grouped].sort(
      (a, b) => (sectionAt.get(a.group) ?? 0) - (sectionAt.get(b.group) ?? 0),
    )
  }, [scoped, q, typed])

  const actions = useMemo(() => contextualSearchActions(scoped), [scoped])

  const commandMatch = useMemo(() => {
    const all = [...goToCommands(role), ...newCommands(pathname)]
    const match = matchCommands(all, q)

    const settled = res !== null && !searching

    const limited =
      q.trim() && !match.leads
        ? settled
          ? match.commands.slice(0, MAX_TYPED_COMMANDS)
          : []
        : match.commands

    return {
      leads: match.leads,
      goTo: limited.filter((c) => c.group === 'Go to'),
      create: limited.filter((c) => c.group === 'New'),
    }
  }, [q, role, pathname, res, searching])

  const commandCount = commandMatch.goTo.length + commandMatch.create.length

  const entryCount =
    buckets.reduce((n, bucket) => n + bucket.results.length, 0) +
    actions.length +
    commandCount

  const { runCommand, go, runAction, seeAll, acceptSuggestion } =
    usePaletteActions({ q, typed, archived, close: () => setOpen(false) })

  const commandGroups = (heading: 'Go to' | 'New', list: PaletteCommand[]) =>
    list.length ? (
      <CommandGroup
        key={heading}
        heading={
          heading === 'Go to'
            ? t('projects.searchPalette.goTo')
            : t('projects.searchPalette.new')
        }
      >
        {list.map((command) => (
          <CommandItem
            key={command.id}
            value={command.id}
            onSelect={(_value, newTab) => runCommand(command, newTab)}
            className={optionRow}
          >
            <span className="pt-px text-fg-muted">
              <Icon name={command.icon} size={14} />
            </span>
            <span className="min-w-0">{command.label}</span>
            <Kbd className={optionHint}>↵</Kbd>
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !entryCount && q.trim()) {
      e.preventDefault()
      seeAll()
    }
  }

  const totalCount = items[0]?.totalCount

  const seeAllLabel =
    scope === SEARCH_SCOPE_ALL && totalCount
      ? t('projects.searchPalette.seeAllCount', { count: totalCount })
      : t('projects.searchPalette.seeAll')

  const showList =
    !error && !(res !== null && q.trim() && entryCount === 0 && !searching)

  return {
    open,
    setOpen,
    platform,
    q,
    setQ,
    scope,
    setScope,
    archived,
    setArchived,
    typed,
    error,
    searching,
    suggestion,
    projects,
    runSearch,
    inputRef,
    items,
    scopeLabel,
    commandMatch,
    commandGroups,
    buckets,
    actions,
    go,
    runAction,
    seeAll,
    acceptSuggestion,
    onKeyDown,
    seeAllLabel,
    showList,
  }
}

export function SearchPalette(
  props: Parameters<typeof usePaletteController>[0],
) {
  const state = usePaletteController(props)

  const {
    open,
    setOpen,
    platform,
    q,
    setQ,
    scope,
    setScope,
    archived,
    setArchived,
    typed,
    searching,
    projects,
    inputRef,
    items,
    commandMatch,
    commandGroups,
    buckets,
    actions,
    go,
    runAction,
    seeAll,
    onKeyDown,
    seeAllLabel,
    showList,
  } = state

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title={t('projects.searchPalette.title')}
      className="w-[min(640px,calc(100vw-32px))] max-md:inset-0 max-md:max-h-dvh max-md:rounded-none max-md:border-0"
    >
      <Command
        label={t('projects.searchPalette.label')}
        query={q}
        onQueryChange={setQ}
        shouldFilter={false}
        loading={searching}
      >
        <CommandInput
          ref={inputRef}

          rowClassName="h-12"
          placeholder={t('projects.searchPalette.placeholder')}
          aria-label={t('projects.searchPalette.label')}
          autoFocus={false}
          onKeyDown={onKeyDown}
          trailing={
            <>
              <Field
                label={
                  <span className="sr-only">
                    {t('projects.searchPalette.scope')}
                  </span>
                }
                className="shrink-0 gap-0"
              >
                <Select
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  aria-label={t('projects.searchPalette.scopeLabel')}
                  className="w-[150px] max-md:w-[128px]"
                >
                  <option value={SEARCH_SCOPE_ALL}>
                    {t('projects.searchPalette.inAll')}
                  </option>
                  {[...(projects.data ?? new Map()).entries()].map(
                    ([id, name]) => (
                      <option key={id} value={id}>
                        {t('projects.searchPalette.inProject', { name })}
                      </option>
                    ),
                  )}
                </Select>
              </Field>
              <Chip
                variant="toggle"
                pressed={archived}
                onClick={() => setArchived((a) => !a)}
                icon="archive"
                aria-label={t('projects.searchPalette.includeArchived')}
              >
                {/* QA3-palette-1 — the scope stays available at every width: the
                    label becomes screen-reader only rather than being removed
                    with the control (the label is also the accessible name). */}
                <span className="max-md:sr-only">
                  {t('projects.searchPalette.includeArchived')}
                </span>
              </Chip>
              {/* The no-code query builder, on the results page with what is
                  typed here carried over. */}
              <Chip
                variant="toggle"
                aria-pressed={undefined}
                onClick={() => seeAll({ builder: true })}
                icon="filter"
                aria-label={t('projects.searchPalette.addFilter')}
              >
                <span className="max-md:sr-only">
                  {t('projects.searchPalette.addFilter')}
                </span>
              </Chip>
              <DialogPrimitive.Close className="inline-flex h-9 cursor-pointer items-center rounded-md border-0 bg-transparent px-2 text-body text-link md:hidden">
                {t('common.actions.cancel')}
              </DialogPrimitive.Close>
            </>
          }
        />
        {!showList ? (
          <PaletteFeedback state={state} />
        ) : (
          <CommandList className="max-h-[440px] pb-2 pt-1 max-md:max-h-none">
            {!q.trim() ? (
              <div className="px-3.5 py-3 text-body text-fg-muted">
                {rich('projects.searchPalette.hint', {
                  mono: (children) => <span className="mono">{children}</span>,
                })}
              </div>
            ) : null}
            {commandMatch.leads ? (
              <>
                {commandGroups('New', commandMatch.create)}
                {commandGroups('Go to', commandMatch.goTo)}
              </>
            ) : null}
            {searching ? (
              <div
                role="status"
                className="px-3.5 py-3 text-body text-fg-muted"
              >
                {t('common.states.searching')}
              </div>
            ) : null}
            {buckets.map((bucket) => (
              <CommandGroup
                key={bucket.group}
                heading={searchResultGroupLabel(bucket.group)}
                action={<span className="num">{bucket.total}</span>}
              >
                {bucket.results.map((result) => {
                  const label = searchResultLabel(result)

                  return (
                    <CommandItem
                      key={resultKey(result)}
                      value={resultKey(result)}
                      onSelect={(_value, newTab, beside, below) =>
                        go(result, newTab, beside, below)
                      }
                      className={optionRow}
                    >
                      <span className="pt-px text-fg-muted">
                        <Icon name={GROUP_ICONS[bucket.group]} size={14} />
                      </span>
                      <span className="min-w-0">
                        {label ? (
                          <span className="mono mr-1.5 text-fg-muted">
                            {label}
                          </span>
                        ) : null}
                        {result.archived ? (
                          <Badge variant="kind" className="mr-1.5 align-middle">
                            {t('projects.searchPalette.archived')}
                          </Badge>
                        ) : null}
                        <Highlight
                          text={result.title}
                          q={(typed ? typed.q : q).trim()}
                        />
                        {searchResultParentLine(result) ? (
                          <span className="block truncate text-label text-fg-muted">
                            {searchResultParentLine(result)}
                          </span>
                        ) : null}
                        <span className="block truncate text-label text-fg-muted">
                          {searchResultContext(
                            result,
                            result.matchedContext,
                          ).map((segment, i) =>
                            segment.highlighted ? (
                              <mark
                                key={i}
                                className="rounded-sm bg-highlight px-px text-fg"
                              >
                                {segment.text}
                              </mark>
                            ) : (
                              <span key={i}>{segment.text}</span>
                            ),
                          )}
                        </span>
                      </span>
                      <Kbd className={optionHint}>↵</Kbd>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
            {commandMatch.leads ? null : (
              <>
                {commandGroups('Go to', commandMatch.goTo)}
                {commandGroups('New', commandMatch.create)}
              </>
            )}
            {actions.length ? (
              <CommandGroup heading={t('projects.searchPalette.actions')}>
                {actions.map((action) => (
                  <CommandItem
                    key={action.id}
                    value={action.id}
                    onSelect={(_value, newTab) => runAction(action, newTab)}
                    className={optionRow}
                  >
                    <span className="pt-px text-fg-muted">
                      <Icon name="plus" size={14} />
                    </span>
                    <span className="min-w-0">{action.label}</span>
                    <Kbd className={optionHint}>↵</Kbd>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        )}
        <CommandFooter hints={false}>
          <span className="max-md:hidden">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('projects.searchPalette.hints.move')}
          </span>
          <span className="max-md:hidden">
            <Kbd>↵</Kbd> {t('projects.searchPalette.hints.open')}
          </span>
          <span className="max-md:hidden">
            <Kbd>{formatShortcut('alt+enter', platform)}</Kbd>{' '}
            {t('projects.searchPalette.hints.beside')}
          </span>
          <span className="max-md:hidden">
            <Kbd>{formatShortcut('alt+shift+enter', platform)}</Kbd>{' '}
            {t('projects.searchPalette.hints.below')}
          </span>
          <span className="max-md:hidden">
            <Kbd>{formatShortcut('mod+enter', platform)}</Kbd>{' '}
            {t('projects.searchPalette.hints.newTab')}
          </span>
          <span className="max-md:hidden">
            <Kbd>{t('projects.searchPalette.hints.keyEsc')}</Kbd>{' '}
            {t('projects.searchPalette.hints.close')}
          </span>
          {items.length > 0 ? (
            <button
              type="button"
              onClick={() => seeAll()}
              className="ml-auto cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-link hover:underline"
            >
              {seeAllLabel}
            </button>
          ) : null}
        </CommandFooter>
      </Command>
    </CommandDialog>
  )
}

function PaletteFeedback({
  state,
}: {
  state: ReturnType<typeof usePaletteController>
}) {
  const {
    q,
    scope,
    archived,
    typed,
    error,
    runSearch,
    items,
    scopeLabel,
    setScope,
    suggestion,
    acceptSuggestion,
    setArchived,
  } = state

  if (error)
    return (
      <div className="px-5 py-7">
        <Notice
          tone="bad"
          title={t('projects.searchPalette.error.title')}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => runSearch(q.trim(), scope, archived, typed)}
            >
              {t('common.actions.tryAgain')}
            </Button>
          }
        >
          {t('projects.searchPalette.error.body')}
        </Notice>
      </div>
    )

  return (
    <div role="status" className="flex flex-col gap-2.5 px-5 py-7">
      {items.length > 0 ? (
        <>
          <div className="font-semibold">
            {t('projects.searchPalette.scopeMiss.title', {
              scope: scopeLabel ?? t('projects.searchPalette.thisProject'),
            })}
          </div>
          <div className="text-body leading-[19px] text-fg-muted">
            {t('projects.searchPalette.scopeMiss.body', {
              count: items.length,
              query: q.trim(),
              scope: scopeLabel ?? t('projects.searchPalette.it'),
            })}
          </div>
          <div className="text-body">
            <button
              type="button"
              onClick={() => setScope(SEARCH_SCOPE_ALL)}
              className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-link hover:underline"
            >
              {t('projects.searchPalette.scopeMiss.all')}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="font-semibold">
            {t('projects.searchPalette.noMatch.title', { query: q.trim() })}
          </div>
          <div className="text-body leading-[19px] text-fg-muted">
            {t('projects.searchPalette.noMatch.body')}
          </div>
          {suggestion ? (
            <div className="text-body">
              {rich('projects.searchPalette.didYouMean', {
                identifier: (
                  <button
                    type="button"
                    onClick={() => acceptSuggestion(suggestion)}
                    className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] font-medium text-link hover:underline"
                  >
                    {suggestion.identifier}
                  </button>
                ),
              })}{' '}
              <span className="text-fg-muted">
                {suggestion.title} ·{' '}
                {Object.entries(SUGGESTION_KIND_LABELS).find(
                  ([kind]) => kind === suggestion.kind,
                )?.[1] ?? suggestion.kind}
              </span>
            </div>
          ) : null}
          <div className="text-label text-fg-muted">
            {archived ? (
              <>
                {t('projects.searchPalette.archivedSearched', {
                  query: q.trim(),
                })}{' '}
                <button
                  type="button"
                  onClick={() => setArchived(false)}
                  className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-link hover:underline"
                >
                  {t('projects.searchPalette.activeOnly')}
                </button>
              </>
            ) : (
              <>
                {t('projects.searchPalette.archivedNotSearched')}{' '}
                <button
                  type="button"
                  onClick={() => setArchived(true)}
                  className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-link hover:underline"
                >
                  {t('projects.searchPalette.includeArchived')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
