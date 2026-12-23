import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { Select } from '#/components/ui/select'
import { PreviewGrid } from '#/components/inventory/preview-grid'
import { ChartRenderer } from '#/components/viz/chart-renderer'
import { t } from '#/copy'
import { sciDataClient } from '#/lib/chart-data'
import type { CanonicalDatasetSource, ResolvedDataset } from '#/lib/chart-data'
import { filterRowsByFlags } from '#/lib/dataset-flags'
import type { DatasetValueFlag } from '#/lib/dataset-flags'
import type { DataClient } from '#/lib/data-client'
import { extensionQueryKeys, listExtensions } from '#/lib/extensions/client'
import { resolveRunnerPoints } from '#/lib/extensions/runner-points'
import type { RunnerItem } from '#/lib/extensions/runner-points'
import type { ExtensionAnalysisKindDeclaration } from '#/lib/extensions/points'
import {
  buildExtensionChart,
  extensionAnalysisNumber,
  readExtensionAnalysisResult,
} from './extension-analysis-result'
import type { ExtensionAnalysisOutcome } from './extension-analysis-result'
import { Field } from '#/components/ui/input'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Notice } from '#/components/ui/alert'

type Kind = RunnerItem<ExtensionAnalysisKindDeclaration>

const NUMERIC = new Set(['decimal', 'integer'])
const CATEGORY = new Set(['category', 'text', 'boolean'])

export function ExtensionAnalysisSection({
  dataset,
  rows,
  flags,
  truncated,
  dataClient = sciDataClient,
}: {
  dataset: CanonicalDatasetSource | null
  rows: ResolvedDataset['rows'] | undefined

  flags?: DatasetValueFlag[]
  truncated: boolean
  dataClient?: DataClient
}) {
  const installs = useQuery({
    queryKey: [...extensionQueryKeys.extensions, 'analysis'],
    queryFn: () => listExtensions(dataClient),
    staleTime: 30_000,
  })

  const kinds = useMemo(
    () => resolveRunnerPoints(installs.data ?? []).analysisKinds,
    [installs.data],
  )

  const queryClient = useQueryClient()
  const [activeName, setActiveName] = useState<string | null>(null)
  const [bindings, setBindings] = useState<Record<string, string>>({})
  const active: Kind | undefined = kinds.find((k) => k.name === activeName)

  const run = useMutation<ExtensionAnalysisOutcome, Error, void>({
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: [...extensionQueryKeys.extensions, 'analysis'],
      }),
    mutationFn: async () => {
      if (!active || !rows) throw new Error(t('plugins.analysis.needsDataset'))

      const body = {
        kind: 'analysis',
        extensionKey: active.extensionKey,
        kindId: active.id,

        rows: filterRowsByFlags(
          rows,
          flags ?? [],
          Object.values(bindings).filter(Boolean),
        ).map((row) =>
          Object.fromEntries(
            active.declaration.inputs
              .filter((input) => bindings[input.name])
              .map((input) => [
                input.name,
                input.type === 'number'
                  ? extensionAnalysisNumber(row[bindings[input.name]])
                  : (row[bindings[input.name]] ?? null),
              ]),
          ),
        ),
      }

      const response = await fetch('/api/plugins/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

      return readExtensionAnalysisResult(response)
    },
  })

  if (kinds.length === 0) return null

  const columns = dataset?.columns ?? []

  const ready =
    active !== undefined &&
    dataset !== null &&
    rows !== undefined &&
    !truncated &&
    active.declaration.inputs.every(
      (input) => !input.required || Boolean(bindings[input.name]),
    )

  return (
    <Card
      render={<section />}
      tone="plain"
      aria-labelledby="extension-analysis-heading"
      className="flex flex-col gap-3"
    >
      <div>
        <SectionHeading as="h3" level="group" id="extension-analysis-heading">
          {t('plugins.analysis.heading')}
        </SectionHeading>
        <p className="text-caption text-fg-muted">
          {t('plugins.analysis.intro')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {kinds.map((kind) => (
          <Button
            key={kind.name}
            type="button"
            size="sm"
            variant={activeName === kind.name ? 'primary' : 'secondary'}
            aria-pressed={activeName === kind.name}
            title={`${kind.declaration.description ?? kind.declaration.title} (${kind.extensionName})`}
            onClick={() => {
              setActiveName(kind.name)
              setBindings({})
              run.reset()
            }}
          >
            <Icon name="sigma" className="size-3.5" aria-hidden />
            {kind.declaration.title}
          </Button>
        ))}
      </div>
      {active ? (
        <div className="flex flex-wrap items-end gap-3">
          {active.declaration.inputs.map((input) => {
            const options = columns.filter((column) =>
              (input.type === 'number' ? NUMERIC : CATEGORY).has(
                column.logicalType,
              ),
            )

            const id = `extension-input-${input.name}`

            return (
              <Field
                label={input.label}
                key={input.name}
                className="min-w-36 flex-1"
              >
                <Select
                  id={id}
                  size="sm"
                  value={bindings[input.name] ?? ''}
                  onChange={(event) =>
                    setBindings((prev) => ({
                      ...prev,
                      [input.name]: event.target.value,
                    }))
                  }
                  className="bg-surface"
                >
                  <option value="">
                    {input.required
                      ? t('plugins.analysis.pickColumn')
                      : t('plugins.analysis.notNeeded')}
                  </option>
                  {options.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )
          })}
          <Button
            type="button"
            size="sm"
            disabled={!ready || run.isPending}
            onClick={() => run.mutate()}
          >
            <Icon name="play" />{' '}
            {run.isPending
              ? t('plugins.analysis.running')
              : t('plugins.analysis.run')}
          </Button>
        </div>
      ) : null}
      {active && truncated ? (
        <p role="status" className="text-caption text-fg-muted">
          {t('plugins.analysis.truncated')}
        </p>
      ) : null}
      {run.isError ? (
        <Notice
          tone="bad"
          role="alert"
          className="text-caption text-danger-text"
        >
          {t('plugins.analysis.failed', { reason: run.error.message })}
        </Notice>
      ) : null}
      {run.data && active ? (
        <ExtensionAnalysisResult outcome={run.data} kind={active} />
      ) : null}
    </Card>
  )
}

function ExtensionAnalysisResult({
  outcome,
  kind,
}: {
  outcome: ExtensionAnalysisOutcome
  kind: Kind
}) {
  const chart = buildExtensionChart(outcome)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption font-medium text-fg-muted">
        {t('plugins.analysis.resultFrom', {
          name: kind.declaration.title,
        })}{' '}
        · {t('plugins.analysis.timing', { ms: outcome.durationMs })}
      </p>
      {chart ? (
        <Card padding="sm" tone="plain">
          <ChartRenderer
            title={kind.declaration.title}
            hideTitle
            spec={chart.spec}
            materialised={chart.materialised}
            frozen={null}
            showTableAlternative={false}
            plotHeight={220}
          />
        </Card>
      ) : null}
      {outcome.rows.length === 0 ? (
        <p className="text-caption text-fg-muted">
          {t('plugins.analysis.noRows')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border">
          <PreviewGrid
            label={kind.declaration.title}
            columns={outcome.columns.map((column) => column.name)}
            rows={outcome.rows
              .slice(0, 200)
              .map((row) =>
                Object.fromEntries(
                  outcome.columns.map((column) => [
                    column.name,
                    String(row[column.name] ?? '—'),
                  ]),
                ),
              )}
            numericColumns={outcome.columns
              .filter((column) => column.type === 'number')
              .map((column) => column.name)}
            maxHeight={320}
          />
        </div>
      )}
    </div>
  )
}
