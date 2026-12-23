import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid, bandRow } from '#/components/inventory/registry-grid'
import type {
  RegistryColumn,
  RegistryRow,
} from '#/components/inventory/registry-grid'
import { SettingsBody } from '#/components/settings/settings-page'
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
import type { DataCheckFinding } from '#/lib/data-check'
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

function changeText(finding: DataCheckFinding): string {
  const target = finding.suggestion ?? ''

  const text =
    finding.check === 'unit_in_name'
      ? t('settings.dataCheck.unitChange', { unit: target })
      : finding.check === 'text_should_link'
        ? t('settings.dataCheck.linkChange', { target })
        : finding.check === 'share_choices'
          ? t(
              finding.field_type === 'text'
                ? 'settings.dataCheck.shareTextChange'
                : 'settings.dataCheck.shareChoicesChange',
              { topic: target },
            )
          : t('settings.dataCheck.descriptionChange')

  return finding.goes_to_draft
    ? `${text} ${t('settings.dataCheck.toDraft')}`
    : text
}

function findingText(finding: DataCheckFinding): string {
  if (finding.check === 'no_description')
    return t('settings.dataCheck.noDescription')

  if (finding.check === 'text_should_link')
    return t('settings.dataCheck.namesARecordType', {
      target: finding.suggestion ?? '',
    })

  if (finding.check === 'share_choices')
    return t(
      finding.field_type === 'text'
        ? 'settings.dataCheck.typedByHand'
        : 'settings.dataCheck.choicesOnlyHere',
      { topic: finding.suggestion ?? '' },
    )

  const unit = finding.suggestion ?? ''
  const text = t('settings.dataCheck.unitOnlyInName', { unit })

  return finding.known_unit === false
    ? `${text} ${t('settings.dataCheck.notUnitKnown', { unit })}`
    : text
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
    let model = ''

    for (const finding of findings) {
      if (finding.model_ref !== model) {
        model = finding.model_ref
        out.push(
          bandRow(
            finding.model_name,
            findings.filter((f) => f.model_ref === model).length,
          ),
        )
      }

      out.push(finding)
    }

    return out
  }, [findings])

  if (report.isError) {
    return (
      <SettingsBody>
        <Notice tone="bad">{t('settings.dataCheck.loadFailed')}</Notice>
      </SettingsBody>
    )
  }

  if (!report.data) {
    return (
      <SettingsBody>
        <Muted>{t('settings.dataCheck.loading')}</Muted>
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
        <span className="font-medium text-fg">{row.original.field_label}</span>
      ),
    },
    {
      id: 'finding',
      header: t('settings.dataCheck.finding'),
      accessorFn: findingText,
    },
    {
      id: 'change',
      header: t('settings.dataCheck.change'),
      accessorFn: changeText,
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
  const target = finding.suggestion ?? ''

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

  return (
    <span className="flex items-center gap-1.5">
      <Button
        size="sm"
        disabled={!canManage || busy}
        onClick={() => onFix(finding)}
      >
        {actionLabel(finding)}
      </Button>
      <Button
        size="sm"
        variant="quiet"
        disabled={!canManage || busy}
        onClick={() => onDismiss(finding, true)}
      >
        {t('settings.dataCheck.leave')}
      </Button>
    </span>
  )
}
