import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMatch } from '@tanstack/react-router'

import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import type { CurveDefinition } from '#/lib/analysis-definition'
import {
  analysisDefinitionQueryKeys,
  analysisDefinitionsDataClient,
  captureDefinitionSourceRevisions,
  createAnalysisDefinition,
  definitionNameFrom,
} from '#/lib/analysis-definitions-data'
import type { CanonicalDatasetSource } from '#/lib/chart-data'
import { CURVE_MODELS } from '#/lib/curve-fit'
import type { CurveModel } from '#/lib/curve-fit'
import type { ChartSpec } from '#/lib/chart-spec'
import type { NotebookBlock } from '#/lib/notebook-data'

const MODEL_LABEL: Record<CurveModel, () => string> = {
  '4pl': () => t('data.analysisPanel.curve4pl'),
  '5pl': () => t('data.analysisPanel.curve5pl'),
  michaelis_menten: () => t('data.analysisPanel.curveMichaelisMenten'),
  exp_decay: () => t('data.analysisPanel.curveExpDecay'),
  exp_growth: () => t('data.analysisPanel.curveExpGrowth'),
}

/** The curve fit that reads the same x and y a chart plots, one per series. */
export function curveFitDefinition(
  spec: ChartSpec,
  model: CurveModel,
): CurveDefinition | null {
  const { x, y, series } = spec.fields

  if (!x || !y.fieldId) return null

  return {
    definitionVersion: 1,
    kind: 'curve',
    datasets: spec.datasets,
    dose: { fieldId: x.fieldId },
    response: { fieldId: y.fieldId },
    model,
    label: null,
    group: series ? { fieldId: series.fieldId } : null,
  }
}

/**
 * One click from a chart to a fitted curve: saves a curve analysis over the
 * chart's own columns and adds it below as an analysis block.
 */
export function FitCurveMenu({
  spec,
  title,
  sources,
  onInsertBelow,
  save = createAnalysisDefinition,
}: {
  spec: ChartSpec | null
  title: string
  sources: CanonicalDatasetSource[]
  onInsertBelow?: (type: string, payload?: NotebookBlock['payload']) => void
  /** Where the definition is stored; the app's own data client by default. */
  save?: typeof createAnalysisDefinition
}) {
  const queryClient = useQueryClient()
  const root = useMatch({ from: '__root__', shouldThrow: false })
  const auth = root?.context.auth

  const fit = useMutation({
    mutationFn: async (model: CurveModel) => {
      const definition = spec ? curveFitDefinition(spec, model) : null

      if (!definition || !auth?.workspace) throw new Error('not ready')

      const base = t('notebook.fitCurve.name', {
        chart: title || t('notebook.fitCurve.fallbackName'),
        model: MODEL_LABEL[model](),
      })

      let lastError: unknown

      for (let attempt = 1; attempt <= 5; attempt += 1)
        try {
          return await save(
            analysisDefinitionsDataClient,
            {
              name: definitionNameFrom(base, attempt),
              definition,
              source_revisions: captureDefinitionSourceRevisions(
                sources,
                definition,
              ),
            },
            auth.workspace.id,
            auth.user.id,
          )
        } catch (error) {
          lastError = error
        }

      throw lastError
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({
        queryKey: analysisDefinitionQueryKeys.all,
      })
      onInsertBelow?.('analysis', { definitionId: saved.id, title: saved.name })
    },
    onError: () => toast(t('notebook.fitCurve.couldNot')),
  })

  if (!onInsertBelow || !spec?.fields.x || !spec.fields.y.fieldId) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('notebook.fitCurve.ariaLabel')}
            disabled={fit.isPending}
          />
        }
      >
        {fit.isPending
          ? t('notebook.fitCurve.fitting')
          : t('notebook.fitCurve.button')}
        <Icon name="chevronDown" size={10} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {CURVE_MODELS.map((model) => (
          <DropdownMenuItem key={model} onClick={() => fit.mutate(model)}>
            {MODEL_LABEL[model]()}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
