import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid, bandRow } from '#/components/inventory/registry-grid'
import type {
  RegistryColumn,
  RegistryRow,
} from '#/components/inventory/registry-grid'
import { SettingsBody } from '#/components/settings/settings-page'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Muted } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import { Tabs } from '#/components/ui/tabs'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  applyDataCheckFix,
  dataCheckKeys,
  fetchDataCheck,
  setDataCheckDismissed,
  undoDataCheckFix,
} from '#/lib/data-check'
import type { DataCheckFinding, DataCheckKey } from '#/lib/data-check'
import { t } from '#/copy'
import { DescribeFieldDialog } from './describe-field-dialog'

const defaultClient = createDataClient()

type Tab = 'todo' | 'waiting' | 'left'

function toTab(value: string): Tab {
  return value === 'waiting' || value === 'left' ? value : 'todo'
}

function tabOf(finding: DataCheckFinding): Tab {
  if (finding.dismissed) return 'left'

  return finding.draft_version === null ? 'todo' : 'waiting'
}

/** What the fix points at, in words: a record type arrives as its key. */
function targetName(finding: DataCheckFinding): string {
  const target = finding.suggestion ?? ''

  return finding.check === 'unit_in_name' ? target : target.replaceAll('_', ' ')
}

/** The problems, what can be fixed in one click first. */
const PROBLEMS = [
  'unit_in_name',
  'text_should_link',
  'share_choices',
  'no_description',
] as const satisfies readonly DataCheckKey[]

/**
 * What changes for this one field. The group row already says what is wrong,
 * so a missing description, which has no detail of its own, says nothing here.
 */
function changeText(finding: DataCheckFinding): string {
  const target = targetName(finding)
  const parts: string[] = []

  if (finding.check === 'unit_in_name') {
    parts.push(t('settings.dataCheck.unitChange', { unit: target }))

    if (finding.known_unit === false)
      parts.push(t('settings.dataCheck.notUnitKnown', { unit: target }))
  } else if (finding.check === 'text_should_link')
    parts.push(t('settings.dataCheck.linkChange', { target }))
  else if (finding.check === 'share_choices')
    parts.push(
      t(
        finding.field_type === 'text'
          ? 'settings.dataCheck.shareTextChange'
          : 'settings.dataCheck.shareChoicesChange',
        { topic: target },
      ),
    )

  if (finding.goes_to_draft) parts.push(t('settings.dataCheck.toDraft'))

  return parts.join(' ')
}

export function DataCheckPanel({
  workspaceId,
  canManage,
  client = defaultClient,
}: {
  workspaceId: string
  canManage: boolean
  client?: DataClient
}) {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('todo')
  const [describing, setDescribing] = useState<DataCheckFinding | null>(null)

  const report = useQuery({
    queryKey: dataCheckKeys.all(workspaceId),
    queryFn: () => fetchDataCheck(client),
    enabled: Boolean(workspaceId),
  })

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: dataCheckKeys.all(workspaceId) })

  const undo = useMutation({
    mutationFn: (fixId: string) => undoDataCheckFix(client, fixId),
    onSuccess: () => {
      toast.success(t('settings.dataCheck.undone'))
      void refresh()
    },
    onError: () => toast.error(t('settings.dataCheck.failed')),
  })

  const fix = useMutation({
    mutationFn: (input: { finding: DataCheckFinding; value?: string }) =>
      applyDataCheckFix(client, {
        check: input.finding.check,
        fieldId: input.finding.subject_id,
        value: input.value,
      }),
    onSuccess: (made, { finding }) => {
      const message =
        made.model_version !== null
          ? t('settings.dataCheck.fixedInDraft', {
              field: finding.field_label,
              version: made.model_version,
              model: finding.model_name,
            })
          : finding.check === 'unit_in_name'
            ? t('settings.dataCheck.fixedUnit', { field: finding.field_label })
            : finding.check === 'text_should_link'
              ? t('settings.dataCheck.fixedLink', {
                  field: finding.field_label,
                })
              : finding.check === 'share_choices'
                ? t('settings.dataCheck.fixedShared', {
                    field: finding.field_label,
                  })
                : t('settings.dataCheck.fixedDescription', {
                    field: finding.field_label,
                  })

      toast.success(message, {
        action: {
          label: t('settings.dataCheck.undo'),
          onClick: () => undo.mutate(made.id),
        },
      })
      setDescribing(null)
      void refresh()
    },
    onError: () => toast.error(t('settings.dataCheck.failed')),
  })

  const dismiss = useMutation({
    mutationFn: (input: { finding: DataCheckFinding; dismissed: boolean }) =>
      setDataCheckDismissed(client, {
        check: input.finding.check,
        fieldId: input.finding.subject_id,
        dismissed: input.dismissed,
      }),
    onSuccess: (_, { finding, dismissed }) => {
      const action = {
        label: t('settings.dataCheck.undo'),
        onClick: () => dismiss.mutate({ finding, dismissed: !dismissed }),
      }

      toast.success(
        t(dismissed ? 'settings.dataCheck.left' : 'settings.dataCheck.shown'),
        dismissed ? { action } : undefined,
      )
      void refresh()
    },
    onError: () => toast.error(t('settings.dataCheck.failed')),
  })

  const findings = useMemo(
    () => (report.data?.findings ?? []).filter((f) => tabOf(f) === tab),
    [report.data, tab],
  )

  const rows = useMemo<RegistryRow<DataCheckFinding>[]>(() => {
    const out: RegistryRow<DataCheckFinding>[] = []

    for (const problem of PROBLEMS) {
      const found = findings.filter((f) => f.check === problem)

      if (found.length === 0) continue
      out.push(
        bandRow(t(`settings.dataCheck.problems.${problem}`), found.length),
        ...found,
      )
    }

    return out
  }, [findings])

  if (report.isError) {
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.dataCheck')}
          error={report.error}
          onRetry={() => void report.refetch()}
          retrying={report.isFetching}
        />
      </SettingsBody>
    )
  }

  if (!report.data) {
    return (
      <SettingsBody>
        <LoadingBlock label={t('settings.dataCheck.loading')} />
      </SettingsBody>
    )
  }

  const { summary } = report.data
  const busy = fix.isPending || dismiss.isPending

  const columns: RegistryColumn<DataCheckFinding>[] = [
    {
      id: 'field',
      header: t('settings.dataCheck.field'),
      accessorFn: (f) => f.field_label,
      cell: ({ row }) => (
        <span className="block truncate font-medium text-fg max-md:max-w-[42vw]">
          {row.original.field_label}
          <span className="ml-1.5 font-normal text-fg-muted md:hidden">
            {row.original.model_name}
          </span>
        </span>
      ),
    },
    {
      id: 'model',
      header: t('settings.dataCheck.model'),
      accessorFn: (f) => f.model_name,
      meta: {
        headerClassName: 'max-md:hidden',
        cellClassName: 'max-md:hidden',
      },
    },
    {
      id: 'change',
      header: t('settings.dataCheck.change'),
      accessorFn: changeText,
      cell: ({ row }) => {
        const text = changeText(row.original)

        return (
          <span
            className="block max-w-[28rem] truncate text-fg-muted"
            title={text}
          >
            {text}
          </span>
        )
      },
      meta: {
        headerClassName: 'max-lg:hidden',
        cellClassName: 'max-lg:hidden',
      },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <FindingActions
          finding={row.original}
          canManage={canManage}
          busy={busy}
          onFix={(finding) =>
            finding.check === 'no_description'
              ? setDescribing(finding)
              : fix.mutate({ finding })
          }
          onDismiss={(finding, dismissed) =>
            dismiss.mutate({ finding, dismissed })
          }
        />
      ),
    },
  ]

  return (
    <SettingsBody className="min-w-0 flex-1">
      <Muted>
        {t('settings.dataCheck.summaryUnits', {
          with: summary.numbers_with_unit,
          total: summary.numbers,
        })}{' '}
        {t('settings.dataCheck.summaryDescriptions', {
          with: summary.described,
          total: summary.fields_checked,
        })}
      </Muted>
      {canManage ? null : (
        <Notice tone="info">{t('settings.dataCheck.readOnly')}</Notice>
      )}
      <Tabs
        mode="state"
        label={t('settings.dataCheck.tabsLabel')}
        variant="segment"
        value={tab}
        onValueChange={(next) => setTab(toTab(next))}
        items={[
          {
            key: 'todo',
            label: t('settings.dataCheck.toDo'),
            count: report.data.open,
          },
          {
            key: 'waiting',
            label: t('settings.dataCheck.waiting'),
            count: report.data.in_draft,
          },
          {
            key: 'left',
            label: t('settings.dataCheck.leftAlone'),
            count: report.data.dismissed,
          },
        ]}
      />
      {findings.length === 0 ? (
        <EmptyState
          icon="checkCircle"
          title={
            tab === 'todo'
              ? t('settings.dataCheck.emptyTitle')
              : t(
                  tab === 'waiting'
                    ? 'settings.dataCheck.nothingWaiting'
                    : 'settings.dataCheck.nothingLeft',
                )
          }
          description={
            tab === 'todo'
              ? t('settings.dataCheck.emptyDescription')
              : undefined
          }
        />
      ) : (
        <TableBox>
          <RegistryGrid
            // Fix and Leave stay one tap away on a phone, not in a menu.
            phoneRows={false}
            label={t('settings.dataCheck.gridLabel')}
            rows={rows}
            columns={columns}
            getRowId={(f) => f.key}
            selectable={false}
          />
        </TableBox>
      )}
      {describing ? (
        <DescribeFieldDialog
          finding={describing}
          busy={fix.isPending}
          onClose={() => setDescribing(null)}
          onSave={(value) => fix.mutate({ finding: describing, value })}
        />
      ) : null}
    </SettingsBody>
  )
}

function actionLabel(finding: DataCheckFinding): string {
  const target = targetName(finding)

  if (finding.check === 'unit_in_name')
    return t('settings.dataCheck.setUnit', { unit: target })

  if (finding.check === 'text_should_link')
    return t('settings.dataCheck.addLink', { target })

  if (finding.check === 'share_choices')
    return t(
      finding.field_type === 'text'
        ? 'settings.dataCheck.shareText'
        : 'settings.dataCheck.shareChoices',
      { topic: target },
    )

  return t('settings.dataCheck.describe')
}

function FindingActions({
  finding,
  canManage,
  busy,
  onFix,
  onDismiss,
}: {
  finding: DataCheckFinding
  canManage: boolean
  busy: boolean
  onFix: (finding: DataCheckFinding) => void
  onDismiss: (finding: DataCheckFinding, dismissed: boolean) => void
}) {
  if (finding.dismissed)
    return (
      <Button
        size="sm"
        disabled={!canManage || busy}
        onClick={() => onDismiss(finding, false)}
      >
        {t('settings.dataCheck.show')}
      </Button>
    )

  if (finding.draft_version !== null)
    return (
      <Button
        size="sm"
        render={
          <Link to="/models/$modelId" params={{ modelId: finding.model_ref }} />
        }
      >
        {t('settings.dataCheck.reviewDraft', {
          version: finding.draft_version,
        })}
      </Button>
    )

  const label = actionLabel(finding)

  return (
    <span className="flex items-center gap-1.5 md:justify-end">
      <Button
        size="sm"
        disabled={!canManage || busy}
        aria-label={label}
        onClick={() => onFix(finding)}
      >
        <span className="max-md:hidden">{label}</span>
        <span className="md:hidden">
          {finding.check === 'no_description'
            ? label
            : t('settings.dataCheck.fixShort')}
        </span>
      </Button>
      <Button
        size="sm"
        variant="quiet"
        disabled={!canManage || busy}
        aria-label={t('settings.dataCheck.leave')}
        onClick={() => onDismiss(finding, true)}
      >
        <span className="max-md:hidden">{t('settings.dataCheck.leave')}</span>
        <span className="md:hidden">{t('settings.dataCheck.leaveShort')}</span>
      </Button>
    </span>
  )
}
