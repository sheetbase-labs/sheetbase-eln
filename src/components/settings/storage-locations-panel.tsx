import { useMemo, useRef, useState } from 'react'
import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { Muted, Section, SectionLayout } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { Tooltip } from '#/components/ui/tooltip'
import { ManageUnitTypes } from '#/components/settings/storage-unit-types-dialog'
import { BoxOccupancy } from '#/components/settings/box-occupancy'
import {
  OutOfRangeNotice,
  StorageReadingsSection,
  useOutOfRangeCounts,
} from '#/components/storage/storage-readings'
import { readingKind } from '#/components/storage/storage-reading-kind'
import { SettingsBody, CheckRow } from '#/components/settings/settings-page'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { useStorageUnitTypes } from '#/lib/storage-unit-types'
import { matchSampleLocations } from '#/lib/storage-positions'
import { cn } from '#/lib/utils'
import {
  EMPTY_NODE_INPUT,
  LEVEL_META,
  childLevel,
  createStorageNode,
  describeBoxGrid,
  describeTemperature,
  fetchStorageTree,
  formatNodePath,
  inputFromNode,
  isArchived,
  setStorageNodeArchived,
  storageKeys,
  unitTypeLabel,
  suggestCode,
  updateStorageNode,
  withStorageNode,
  validateNodeInput,
} from '#/lib/storage-locations'
import type {
  NodeInput,
  StorageLevel,
  StorageNode,
  StorageTree,
  UnitTypeOption,
} from '#/lib/storage-locations'
import { t } from '#/copy'

const defaultClient = createDataClient()

function errorMessage(error: Error): string {
  return error instanceof Error
    ? error.message
    : t('settings.storageLocationsPanel.databaseRefused')
}

function plural(count: number, level: StorageLevel): string {
  return `${count} ${count === 1 ? LEVEL_META[level].label.toLowerCase() : LEVEL_META[level].plural}`
}

export function StorageLocationsPanel({
  workspaceId,
  canManage,
  client = defaultClient,
}: {
  workspaceId: string
  canManage: boolean
  client?: DataClient
}) {
  const queryClient = useQueryClient()

  const tree = useQuery({
    queryKey: storageKeys.all(workspaceId),
    queryFn: () => fetchStorageTree(client),
    enabled: Boolean(workspaceId),
  })

  const typeOptions = useStorageUnitTypes(client, workspaceId)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string> | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const [adding, setAdding] = useState<{
    level: StorageLevel
    parent: StorageNode | null
  } | null>(null)

  const data = tree.data

  const open = useMemo(() => {
    if (expanded) return expanded

    return new Set(
      (data?.nodes ?? [])
        .filter((n) => n.level === 'site' || n.level === 'room')
        .map((n) => n.id),
    )
  }, [expanded, data])

  const selected = (selectedId && data?.byId.get(selectedId)) || null
  const out = useOutOfRangeCounts(data)

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: storageKeys.all(workspaceId) })

  if (tree.isError) {
    return (
      <SettingsBody>
        <Notice tone="bad">
          {t('settings.storageLocationsPanel.storageLocationsCould')}
          {errorMessage(tree.error)}
        </Notice>
      </SettingsBody>
    )
  }

  if (!data) {
    return (
      <SettingsBody>
        <Muted>
          {t('settings.storageLocationsPanel.loadingStorageLocations')}
        </Muted>
      </SettingsBody>
    )
  }

  const archivedCount = data.nodes.filter((n) => n.archivedAt).length

  const sites = data
    .childrenOf(null)
    .filter((n) => showArchived || !n.archivedAt)

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <SettingsBody className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-3">
          {canManage ? (
            <Button
              icon="plus"
              onClick={() => setAdding({ level: 'site', parent: null })}
            >
              {t('settings.storageLocationsPanel.newSite')}
            </Button>
          ) : null}
          {canManage ? (
            <ManageUnitTypes
              workspaceId={workspaceId}
              client={client}
              options={typeOptions}
            />
          ) : null}
          {canManage ? (
            <MatchSamples
              client={client}
              workspaceId={workspaceId}
              held={data.nodes.reduce(
                (sum, n) => sum + (n.level === 'site' ? n.held : 0),
                0,
              )}
              onMatched={refresh}
            />
          ) : null}
          <span className="flex-1" />
          {archivedCount > 0 ? (
            <CheckRow
              checked={showArchived}
              onCheckedChange={(v) => setShowArchived(v)}
              className="text-label"
              title={
                <span className="text-fg-muted">
                  {t('settings.storageLocationsPanel.showArchived', {
                    archivedCount,
                  })}
                </span>
              }
            />
          ) : null}
        </div>
        <OutOfRangeNotice tree={data} onSelect={setSelectedId} />
        <PickHint show={!selected && sites.length > 0} />
        {sites.length === 0 ? (
          <EmptyState
            icon="box"
            title={t('settings.storageLocationsPanel.storageLocationsYet')}
            description={t(
              'settings.storageLocationsPanel.addSiteThenDescription',
            )}
            action={
              canManage ? (
                <Button
                  variant="primary"
                  icon="plus"
                  onClick={() => setAdding({ level: 'site', parent: null })}
                >
                  {t('settings.storageLocationsPanel.newSite')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div
            role="tree"
            aria-label={t(
              'settings.storageLocationsPanel.storageLocationsAria',
            )}
            className="flex flex-col rounded-md border border-border"
          >
            {sites.map((site) => (
              <TreeBranch
                key={site.id}
                node={site}
                tree={data}
                depth={0}
                open={open}
                showArchived={showArchived}
                selectedId={selectedId}
                typeOptions={typeOptions}
                outOfRange={out}
                onSelect={setSelectedId}
                onToggle={(id) => {
                  const next = new Set(open)

                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  setExpanded(next)
                }}
              />
            ))}
          </div>
        )}
        {selected && readingKind(selected) ? (
          <StorageReadingsSection
            key={selected.id}
            node={selected}
            canLog={canManage}
            canSetLimits={canManage}
          />
        ) : null}
      </SettingsBody>
      <SelectedLocationAside
        selected={selected}
        tree={data}
        canManage={canManage}
        client={client}
        typeOptions={typeOptions}
        onAdd={(level, parent) => setAdding({ level, parent })}
        onChanged={refresh}
      />
      {adding ? (
        <AddLocationDialog
          level={adding.level}
          parent={adding.parent}
          tree={data}
          workspaceId={workspaceId}
          client={client}
          typeOptions={typeOptions}
          onClose={() => setAdding(null)}
          onCreated={() => {
            if (adding.parent) {
              setExpanded(new Set([...open, adding.parent.id]))
            }

            void refresh()
            setAdding(null)
          }}
        />
      ) : null}
    </div>
  )
}

function PickHint({ show }: { show: boolean }) {
  if (!show) return null

  return <Muted>{t('settings.storageLocationsPanel.pickSiteRoom')}</Muted>
}

/** The details panel only exists once a location is picked. */
function SelectedLocationAside({
  selected,
  tree,
  canManage,
  client,
  typeOptions,
  onAdd,
  onChanged,
}: {
  selected: StorageNode | null
  tree: React.ComponentProps<typeof LocationDetails>['tree']
  canManage: boolean
  client: DataClient
  typeOptions: React.ComponentProps<typeof LocationDetails>['typeOptions']
  onAdd: (level: StorageLevel, parent: StorageNode) => void
  onChanged: () => void
}) {
  if (!selected) return null

  return (
    <aside
      aria-label={t('settings.storageLocationsPanel.locationDetailsAria')}
      className="shrink-0 border-t border-border bg-surface p-4 lg:w-[320px] lg:border-l lg:border-t-0"
    >
      <LocationDetails
        key={selected.id}
        node={selected}
        tree={tree}
        canManage={canManage}
        client={client}
        typeOptions={typeOptions}
        onAdd={(level) => onAdd(level, selected)}
        onChanged={onChanged}
      />
    </aside>
  )
}

const LEVEL_ICON = {
  site: 'home',
  room: 'folder',
  unit: 'database',
  shelf: 'table',
  rack: 'template',
  box: 'box',
} as const

function TreeBranch({
  node,
  tree,
  depth,
  open,
  showArchived,
  selectedId,
  typeOptions,
  outOfRange,
  onSelect,
  onToggle,
}: {
  node: StorageNode
  tree: StorageTree
  depth: number
  open: ReadonlySet<string>
  showArchived: boolean
  selectedId: string | null
  typeOptions: readonly UnitTypeOption[]
  outOfRange: ReturnType<typeof useOutOfRangeCounts>
  onSelect: (id: string) => void
  onToggle: (id: string) => void
}) {
  const children = tree
    .childrenOf(node)
    .filter((c) => showArchived || !c.archivedAt)

  const isOpen = open.has(node.id)
  const selected = selectedId === node.id

  return (
    <div role="none">
      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={selected}
        aria-expanded={children.length ? isOpen : undefined}
        className={cn(
          'flex h-8 cursor-pointer items-center gap-1.5 border-b border-border-subtle pr-3 text-body hover:bg-surface-hover',
          selected && 'bg-nav-selected hover:bg-nav-selected',
          node.archivedAt && 'text-fg-muted',
        )}
        style={{ paddingLeft: 8 + depth * 18 }}
        tabIndex={0}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[data-tree-toggle]')
          ) {
            onToggle(node.id)

            return
          }

          onSelect(node.id)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSelect(node.id)
          } else if (event.key === 'ArrowRight' && children.length && !isOpen) {
            onToggle(node.id)
          } else if (event.key === 'ArrowLeft' && isOpen) {
            onToggle(node.id)
          }
        }}
      >
        <span data-tree-toggle="" className="inline-flex shrink-0">
          <button
            type="button"
            aria-label={
              isOpen
                ? t('settings.storageLocationsPanel.collapse', {
                    name: node.name,
                  })
                : t('settings.storageLocationsPanel.expand', {
                    name: node.name,
                  })
            }
            tabIndex={-1}
            className={cn(
              'flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-fg-muted hover:bg-surface-hover disabled:pointer-events-none',
              children.length === 0 && 'invisible',
            )}
            onClick={(event) => {
              event.stopPropagation()
              onToggle(node.id)
            }}
          >
            <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={12} />
          </button>
        </span>
        <StorageNodeLabels
          node={node}
          typeOptions={typeOptions}
          outOfRange={outOfRange}
        />
      </div>
      {isOpen
        ? children.map((child) => (
            <TreeBranch
              key={child.id}
              node={child}
              tree={tree}
              depth={depth + 1}
              open={open}
              showArchived={showArchived}
              selectedId={selectedId}
              typeOptions={typeOptions}
              outOfRange={outOfRange}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ))
        : null}
    </div>
  )
}

function StorageNodeLabels({
  node,
  typeOptions,
  outOfRange,
}: {
  node: StorageNode
  typeOptions: readonly UnitTypeOption[]
  outOfRange: ReturnType<typeof useOutOfRangeCounts>
}) {
  const outBelow = outOfRange.counts.get(node.id) ?? 0
  const outHere = outOfRange.own.has(node.id)

  return (
    <>
      <Icon
        name={LEVEL_ICON[node.level]}
        size={14}
        className="shrink-0 text-fg-muted"
      />
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
      {outBelow > 0 ? (
        <Status tone="bad">
          {outHere
            ? t('settings.storageReadings.treeOut')
            : t('settings.storageReadings.treeOutBelow', { count: outBelow })}
        </Status>
      ) : null}
      {node.archivedAt ? (
        <span className="text-label text-fg-muted">
          {t('settings.storageLocationsPanel.archived')}
        </span>
      ) : node.unitType ? (
        <span className="text-label text-fg-muted">
          {unitTypeLabel(typeOptions, node.unitType)}
        </span>
      ) : null}
      {node.held > 0 ? (
        <span className="num text-label text-fg-muted">
          {node.held} {node.held === 1 ? 'sample' : 'samples'}
        </span>
      ) : null}
    </>
  )
}

function LocationDetails({
  node,
  tree,
  canManage,
  client,
  typeOptions,
  onAdd,
  onChanged,
}: {
  node: StorageNode
  tree: StorageTree
  canManage: boolean
  client: DataClient
  typeOptions: readonly UnitTypeOption[]
  onAdd: (level: StorageLevel) => void
  onChanged: () => void
}) {
  const meta = LEVEL_META[node.level]
  const [input, setInput] = useState<NodeInput>(() => inputFromNode(node))
  const dirty = JSON.stringify(input) !== JSON.stringify(inputFromNode(node))
  const problem = validateNodeInput(node.level, input, true)

  const hasTemperature =
    (node.level === 'site' || node.level === 'room' || node.level === 'unit') &&
    (canManage ||
      node.temperatureMinC !== null ||
      node.temperatureMaxC !== null)

  const set = (patch: Partial<NodeInput>) => setInput({ ...input, ...patch })

  return (
    <div className="flex flex-col gap-4">
      <LocationSummary
        node={node}
        tree={tree}
        client={client}
        canManage={canManage}
      />

      <div className="flex flex-col gap-3">
        <Field label={t('settings.storageLocationsPanel.name')}>
          <Input
            value={input.name}
            disabled={!canManage}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        {meta.hasCode ? (
          <Field label={t('settings.storageLocationsPanel.code')}>
            <Input
              value={input.code}
              disabled={!canManage}
              onChange={(e) => set({ code: e.target.value })}
            />
          </Field>
        ) : null}
        {node.level === 'unit' ? (
          <Field label={t('settings.storageLocationsPanel.type')}>
            <Select
              value={input.unitType}
              disabled={!canManage}
              onChange={(e) => set({ unitType: e.target.value })}
            >
              {typeOptions.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {hasTemperature ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('settings.storageLocationsPanel.lowestC')}>
              <Input
                inputMode="decimal"
                value={input.temperatureMinC}
                disabled={!canManage}
                onChange={(e) => set({ temperatureMinC: e.target.value })}
              />
            </Field>
            <Field label={t('settings.storageLocationsPanel.highestC')}>
              <Input
                inputMode="decimal"
                value={input.temperatureMaxC}
                disabled={!canManage}
                onChange={(e) => set({ temperatureMaxC: e.target.value })}
              />
            </Field>
          </div>
        ) : null}
        {canManage && dirty && problem ? (
          <span className="text-label text-danger-text">{problem}</span>
        ) : null}
      </div>

      {canManage ? (
        <LocationActions
          node={node}
          input={input}
          client={client}
          onAdd={onAdd}
          onChanged={onChanged}
        />
      ) : null}
    </div>
  )
}

function LocationSummary({
  node,
  tree,
  client,
  canManage,
}: {
  node: StorageNode
  tree: StorageTree
  client: DataClient
  canManage: boolean
}) {
  const meta = LEVEL_META[node.level]
  const inherited = !node.archivedAt && isArchived(tree, node)
  const child = childLevel(node.level)
  const contents = tree.childrenOf(node).filter((c) => !c.archivedAt)

  return (
    <>
      <SectionLayout mode="stack">
        <Section title={node.name} className="gap-0">
          <div>
            <p className="m-0 mt-0.5 text-label text-fg-muted">
              {meta.label}
              {node.level === 'box' && describeBoxGrid(node)
                ? ` · ${describeBoxGrid(node)} grid`
                : ''}
              {describeTemperature(node)
                ? ` · ${describeTemperature(node)}`
                : ''}
            </p>
            <p className="m-0 mt-1 text-label text-fg-muted">
              {formatNodePath(tree, node)}
            </p>
          </div>
        </Section>
      </SectionLayout>
      <div className="flex flex-col gap-1 text-body">
        <Status tone={node.archivedAt ? 'draft' : 'ok'}>
          {node.archivedAt
            ? 'Archived'
            : inherited
              ? t('settings.storageLocationsPanel.archivedLocation')
              : t('settings.storageLocationsPanel.use')}
        </Status>
        <span className="text-label text-fg-muted">
          {node.held > 0
            ? `${node.held} ${node.held === 1 ? 'sample' : 'samples'} stored here`
            : t('settings.storageLocationsPanel.samplesStored')}
          {child && contents.length
            ? ` · ${plural(contents.length, child)}`
            : ''}
        </span>
      </div>

      {node.level === 'box' && node.rows && node.cols ? (
        <BoxOccupancy
          boxId={node.id}
          name={node.name}
          rows={node.rows}
          cols={node.cols}
          client={client}
          canManage={canManage}
        />
      ) : null}
    </>
  )
}

function LocationActions({
  node,
  input,
  client,
  onAdd,
  onChanged,
}: {
  node: StorageNode
  input: NodeInput
  client: DataClient
  onAdd: (level: StorageLevel) => void
  onChanged: () => void
}) {
  const meta = LEVEL_META[node.level]
  const child = childLevel(node.level)
  const dirty = JSON.stringify(input) !== JSON.stringify(inputFromNode(node))
  const problem = validateNodeInput(node.level, input, true)

  // Both answer on the click; a refusal puts the tree back and says why.
  const save = useInstantSetting<StorageTree, NodeInput>({
    queryKey: ['storage-locations'],
    apply: (tree, next) =>
      withStorageNode(tree, node.id, {
        name: next.name.trim(),
        code: next.code.trim() || null,
        unitType: node.level === 'unit' ? next.unitType : node.unitType,
        temperatureMinC: next.temperatureMinC.trim()
          ? Number(next.temperatureMinC)
          : null,
        temperatureMaxC: next.temperatureMaxC.trim()
          ? Number(next.temperatureMaxC)
          : null,
      }),
    save: (next) => updateStorageNode(client, node, next),
    onSaved: () => {
      toast(
        t('settings.storageLocationsPanel.savedToast', { label: meta.label }),
      )
      onChanged()
    },
    describeError: errorMessage,
  })

  const archive = useInstantSetting<StorageTree, boolean>({
    queryKey: ['storage-locations'],
    apply: (tree, archived) =>
      withStorageNode(tree, node.id, {
        archivedAt: archived ? new Date().toISOString() : null,
      }),
    save: (archived) => setStorageNodeArchived(client, node, archived),
    onSaved: (_, archived) => {
      toast(archived ? `${node.name} archived` : `${node.name} restored`)
      onChanged()
    },
    describeError: errorMessage,
  })

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!dirty || Boolean(problem)}
          onClick={() => save.run(input)}
        >
          {t('common.actions.saveChanges')}
        </Button>
        {child && !node.archivedAt ? (
          <Button icon="plus" onClick={() => onAdd(child)}>
            {t('settings.storageLocationsPanel.add', {
              label: LEVEL_META[child].label.toLowerCase(),
            })}
          </Button>
        ) : null}
      </div>
      {node.archivedAt ? (
        <Button onClick={() => archive.run(false)}>
          {t('common.actions.restore')}
        </Button>
      ) : (
        <>
          <Button
            variant="danger"
            icon="archive"
            disabled={node.held > 0}
            onClick={() => archive.run(true)}
          >
            {t('settings.storageLocationsPanel.archive', {
              label: meta.label.toLowerCase(),
            })}
          </Button>
          <span className="text-label text-fg-muted">
            {node.held > 0
              ? t('settings.storageLocationsPanel.moveSamplesSomewhere')
              : t('settings.storageLocationsPanel.archivedLocationsStay')}
          </span>
        </>
      )}
    </div>
  )
}

function AddLocationDialog({
  level,
  parent,
  tree,
  workspaceId,
  client,
  typeOptions,
  onClose,
  onCreated,
}: {
  level: StorageLevel
  parent: StorageNode | null
  tree: StorageTree
  workspaceId: string
  client: DataClient
  typeOptions: readonly UnitTypeOption[]
  onClose: () => void
  onCreated: () => void
}) {
  const meta = LEVEL_META[level]
  const [input, setInput] = useState<NodeInput>(EMPTY_NODE_INPUT)
  const codeEdited = useRef(false)
  const problem = validateNodeInput(level, input, false)
  const siblings = tree.childrenOf(parent)

  const nextPosition =
    siblings.reduce((max, s) => Math.max(max, s.position ?? 0), 0) + 1

  const create = useMutation({
    mutationFn: () =>
      createStorageNode(
        client,
        workspaceId,
        level,
        parent,
        input,
        nextPosition,
      ),
    onSuccess: () => {
      toast(
        t('settings.storageLocationsPanel.addedToast', { label: meta.label }),
      )
      onCreated()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const set = (patch: Partial<NodeInput>) => setInput({ ...input, ...patch })

  const hasTemperature =
    level === 'site' || level === 'room' || level === 'unit'

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('settings.storageLocationsPanel.new', {
            label: meta.label.toLowerCase(),
          })}
          description={
            parent ? `In ${formatNodePath(tree, parent)}` : undefined
          }
        />
        <DialogBody>
          <Field label={t('settings.storageLocationsPanel.name')} required>
            <Input
              autoFocus
              value={input.name}
              onChange={(e) => {
                const next: Partial<typeof input> = { name: e.target.value }

                if (!codeEdited.current) next.code = suggestCode(e.target.value)
                set(next)
              }}
            />
          </Field>
          {meta.hasCode ? (
            <Field
              label={t('settings.storageLocationsPanel.code')}
              required
              hint={t('settings.storageLocationsPanel.shortLabelListsHint')}
            >
              <Input
                value={input.code}
                onChange={(e) => {
                  codeEdited.current = true
                  set({ code: e.target.value })
                }}
              />
            </Field>
          ) : null}
          {level === 'unit' ? (
            <Field label={t('settings.storageLocationsPanel.type')}>
              <Select
                value={input.unitType}
                onChange={(e) => set({ unitType: e.target.value })}
              >
                {typeOptions.map((type) => (
                  <option key={type.key} value={type.key}>
                    {type.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {hasTemperature ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('settings.storageLocationsPanel.lowestC')}>
                <Input
                  inputMode="decimal"
                  value={input.temperatureMinC}
                  onChange={(e) => set({ temperatureMinC: e.target.value })}
                />
              </Field>
              <Field label={t('settings.storageLocationsPanel.highestC')}>
                <Input
                  inputMode="decimal"
                  value={input.temperatureMaxC}
                  onChange={(e) => set({ temperatureMaxC: e.target.value })}
                />
              </Field>
            </div>
          ) : null}
          {level === 'box' ? (
            <div className="grid grid-cols-2 gap-2">
              <Field
                label={t('settings.storageLocationsPanel.rows')}
                hint={t('settings.storageLocationsPanel.lettersZTopHint')}
              >
                <Input
                  inputMode="numeric"
                  value={input.rows}
                  onChange={(e) => set({ rows: e.target.value })}
                />
              </Field>
              <Field
                label={t('settings.storageLocationsPanel.columns')}
                hint={t('settings.storageLocationsPanel.numbers1LeftHint')}
              >
                <Input
                  inputMode="numeric"
                  value={input.cols}
                  onChange={(e) => set({ cols: e.target.value })}
                />
              </Field>
              <span className="col-span-2 text-label text-fg-muted">
                {t('settings.storageLocationsPanel.boxCannotChange')}
              </span>
            </div>
          ) : null}
          {input.name.trim() && problem ? (
            <span className="text-label text-danger-text">{problem}</span>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={Boolean(problem) || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? t('settings.storageLocationsPanel.adding')
              : t('settings.storageLocationsPanel.add', {
                  label: meta.label.toLowerCase(),
                })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MatchSamples({
  client,
  workspaceId,
  held,
  onMatched,
}: {
  client: DataClient
  workspaceId: string

  held: number
  onMatched: () => void
}) {
  const queryClient = useQueryClient()

  const typed = useQuery({
    queryKey: ['storage-positions', 'typed-places', workspaceId],
    queryFn: async () =>
      (
        await client.list<{ loc: string | null }>(
          'records',
          '?kind=eq.sample&archived_at=is.null&status=not.in.(consumed,disposed)&select=loc:properties->>storageLocation&limit=5000',
        )
      ).filter((row) => row.loc?.trim()).length,
    enabled: Boolean(workspaceId),
  })

  const unfiled = Math.max(0, (typed.data ?? 0) - held)

  const match = useMutation({
    mutationFn: () => matchSampleLocations(client, workspaceId),
    onSuccess: (result) => {
      toast(
        result.matched > 0
          ? t('settings.storageLocationsPanel.matchedToast', {
              count: result.matched,
            })
          : t('settings.storageLocationsPanel.nothingToMatchToast'),
      )
      void queryClient.invalidateQueries({ queryKey: ['storage-positions'] })
      onMatched()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  if (typed.isPending || unfiled === 0) return null

  return (
    <div className="flex items-center gap-2">
      <Tooltip content={t('settings.storageLocationsPanel.matchHint')}>
        <Button
          icon="check"
          disabled={match.isPending}
          onClick={() => match.mutate()}
        >
          {t('settings.storageLocationsPanel.matchSamples')}
        </Button>
      </Tooltip>
      <span className="text-label text-fg-muted">
        {t('settings.storageLocationsPanel.unfiled', { count: unfiled })}
      </span>
    </div>
  )
}
