/**
 * The Plates page: plate reads checked against their own controls, potency
 * across plates, and the worklists that move liquid for them.
 */
import { useColumnFilter } from '#/components/inventory/column-filter'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useListArrange } from '#/components/inventory/list-arrange'
import { ListHeader, ListToolbar } from '#/components/inventory/list'
import { Button } from '#/components/ui/button'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchPlateRuns,
  fetchPlateWorklists,
  plateRunKeys,
} from '#/lib/plate-runs'
import type { PlateRunRow, PlateWorklistRow } from '#/lib/plate-runs'
import type { ListArrange } from '#/components/inventory/list-arrange'
import type { ListFilter } from '#/components/inventory/list-filter'

import { takePlateFile } from '#/lib/plate-file-handoff'

import { NewRunDialog } from './new-run-dialog'
import {
  platesTabSchema,
  usePlateRunColumns,
  usePlateWorklistColumns,
} from './-plates-columns'
import type { PlatesTab } from './-plates-columns'
import { PlatesBody } from './-plates-body'
import { runMatches, worklistMatches } from './plates-shared'
import { RunDetail } from './run-detail'
import { WorklistDialog } from './worklist-dialogs'

export function PlatesPage({
  canWrite,
  workspaceId,
  runId,
  startNew = false,
  onOpenRun,
}: {
  canWrite: boolean
  workspaceId: string
  runId?: string
  /** Open the new run dialog at once, with the file another page handed over. */
  startNew?: boolean
  onOpenRun: (id: string | undefined) => void
}) {
  const [tab, setTab] = useState<PlatesTab>('runs')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(startNew && canWrite)
  const [handedFile] = useState(() => (startNew ? takePlateFile() : null))

  const [openWorklist, setOpenWorklist] = useState<PlateWorklistRow | null>(
    null,
  )

  const runs = useQuery({
    queryKey: plateRunKeys.list,
    queryFn: () => fetchPlateRuns(notebookDataClient),
    staleTime: 10_000,
  })

  const worklists = useQuery({
    queryKey: plateRunKeys.worklists,
    queryFn: () => fetchPlateWorklists(notebookDataClient),
    staleTime: 10_000,
  })

  const all = useMemo(() => runs.data ?? [], [runs.data])
  const needle = q.trim().toLowerCase()

  const matchingRuns = useMemo(
    () => all.filter((r) => runMatches(r, needle)),
    [all, needle],
  )

  const visibleWorklists = (worklists.data ?? []).filter((w) =>
    worklistMatches(w, needle),
  )

  const runColumns = usePlateRunColumns(all)

  const { filter, rows: visibleRuns } = useColumnFilter(
    runColumns,
    matchingRuns,
    all,
  )

  const worklistColumns = usePlateWorklistColumns()
  const runArrange = useListArrange({ rows: visibleRuns, columns: runColumns })

  const worklistArrange = useListArrange({
    rows: visibleWorklists,
    columns: worklistColumns,
  })

  if (runId) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <RunDetail
          runId={runId}
          canWrite={canWrite}
          onBack={() => onOpenRun(undefined)}
        />
      </div>
    )
  }

  const newButton = canWrite ? (
    <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
      {t('plates.newRun')}
    </Button>
  ) : null

  // One primary per page: the blank state offers the same step in neutral.
  const emptyNewButton = canWrite ? (
    <Button onClick={() => setCreating(true)}>{t('plates.newRun')}</Button>
  ) : null

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('plates.title')}
        total={
          tab === 'worklists'
            ? worklists.isPending
              ? undefined
              : visibleWorklists.length
            : runs.isPending
              ? undefined
              : visibleRuns.length
        }
        countNoun={
          tab === 'worklists'
            ? t('plates.countWorklists', { count: visibleWorklists.length })
            : t('plates.countRuns', { count: visibleRuns.length })
        }
        actions={newButton}
        tabs={
          <Tabs
            mode="state"
            variant="strip"
            label={t('plates.title')}
            value={tab}
            onValueChange={(value) => setTab(platesTabSchema.parse(value))}
            items={[
              {
                key: 'runs',
                label: t('plates.tabs.runs'),
                count: runs.isPending ? undefined : all.length,
              },
              { key: 'potency', label: t('plates.tabs.potency'), end: true },
              { key: 'quality', label: t('plates.tabs.quality'), end: true },
              {
                key: 'worklists',
                label: t('plates.tabs.worklists'),
                end: true,
                count: worklists.isPending
                  ? undefined
                  : (worklists.data ?? []).length,
              },
            ]}
          />
        }
      />
      <PlatesToolbar
        tab={tab}
        q={q}
        onSearch={setQ}
        filter={filter}
        runArrange={runArrange}
        worklistArrange={worklistArrange}
      />
      <PlatesBody
        tab={tab}
        runs={runs}
        worklists={worklists}
        allRuns={all}
        visibleRuns={visibleRuns}
        visibleWorklists={visibleWorklists}
        runColumns={runColumns}
        worklistColumns={worklistColumns}
        runGrid={runArrange.grid}
        worklistGrid={worklistArrange.grid}
        needle={needle}
        canWrite={canWrite}
        workspaceId={workspaceId}
        newButton={emptyNewButton}
        onOpenRun={onOpenRun}
        onOpenWorklist={setOpenWorklist}
      />
      <NewRunDialog
        open={creating}
        initialFile={handedFile}
        onOpenChange={setCreating}
        onCreated={(run) => onOpenRun(run.id)}
      />
      <WorklistDialog
        worklist={openWorklist}
        canWrite={canWrite}
        onClose={() => setOpenWorklist(null)}
      />
    </div>
  )
}

/** The runs and worklists tabs search, filter, sort and group; the others do not. */
function PlatesToolbar({
  tab,
  q,
  onSearch,
  filter,
  runArrange,
  worklistArrange,
}: {
  tab: PlatesTab
  q: string
  onSearch: (q: string) => void
  filter: ListFilter
  runArrange: ListArrange<PlateRunRow>
  worklistArrange: ListArrange<PlateWorklistRow>
}) {
  const shared = {
    q,
    onSearch,
    placeholder: t('plates.searchPlaceholder'),
    label: t('plates.searchPlaceholder'),
  }

  if (tab === 'runs')
    return <ListToolbar {...shared} filter={filter} arrange={runArrange} />

  if (tab === 'worklists')
    return <ListToolbar {...shared} arrange={worklistArrange} />

  return null
}
