import { useMutation, useQueryClient } from '@tanstack/react-query'
import { sheetDefinitionSnapshot } from '#/lib/analysis-block'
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
import {
  analysisDefinitionQueryKeys,
  analysisDefinitionsDataClient,
  captureDefinitionSourceRevisions,
  createAnalysisDefinition,
  definitionNameFrom,
} from '#/lib/analysis-definitions-data'
import type { CanonicalDatasetSource } from '#/lib/chart-data'
import { curveFitDefinition } from '#/lib/curve-fit-definition'
import { CURVE_MODELS } from '#/lib/curve-fit'
import type { CurveModel } from '#/lib/curve-fit'
import type { ChartSpec } from '#/lib/chart-spec'
import type { NotebookBlock } from '#/lib/notebook-data'

/** Counts up first, then jumps so a chart fitted many times still saves. */
function numberForAttempt(attempt: number) {
  return attempt <= 3 ? attempt : 3 + Math.ceil(Math.random() * 900)
}

const MODEL_LABEL: Record<CurveModel, () => string> = {
  '4pl': () => t('data.analysisPanel.curve4pl'),
  '5pl': () => t('data.analysisPanel.curve5pl'),
  michaelis_menten: () => t('data.analysisPanel.curveMichaelisMenten'),
  exp_decay: () => t('data.analysisPanel.curveExpDecay'),
  exp_growth: () => t('data.analysisPanel.curveExpGrowth'),
}

export function FitCurveMenu({
  spec,
  title,
  sources,
  readOnly = false,
  onInsertBelow,
  save = createAnalysisDefinition,
}: {
  spec: ChartSpec | null
  title: string
  sources: CanonicalDatasetSource[]
  readOnly?: boolean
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
          const saved = await save(
            analysisDefinitionsDataClient,
            {
              name: definitionNameFrom(base, numberForAttempt(attempt)),
              definition,
              source_revisions: captureDefinitionSourceRevisions(
                sources,
                definition,
              ),
            },
            auth.workspace.id,
            auth.user.id,
          )

          return { saved, definition }
        } catch (error) {
          lastError = error
        }

      throw lastError
    },
    onSuccess: ({ saved, definition }) => {
      void queryClient.invalidateQueries({
        queryKey: analysisDefinitionQueryKeys.all,
      })
      // A sheet cannot be pinned as a dataset version, so the settings travel
      // with the block and a review can work the fit out from the frozen sheet.
      const snapshot = sheetDefinitionSnapshot(definition)

      const base = { definitionId: saved.id, title: saved.name }

      onInsertBelow?.(
        'analysis',
        snapshot === undefined
          ? base
          : { ...base, definitionSnapshot: snapshot },
      )
    },
    onError: () => toast(t('notebook.fitCurve.couldNot')),
  })

  if (readOnly || !onInsertBelow || !spec?.fields.x || !spec.fields.y.fieldId)
    return null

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
