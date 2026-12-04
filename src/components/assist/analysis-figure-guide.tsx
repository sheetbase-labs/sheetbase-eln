import { GUIDED_ACCEPTS, evaluateAnalysisToFigure } from '#/lib/assist-guide'
import type { GuideAcceptKey } from '#/lib/assist-guide'
import type { ChartColumn, ChartSpec } from '#/lib/chart-spec'
import { validateComparativeViewConfig } from '#/lib/comparative-view'
import type { ComparativeViewConfig } from '#/lib/comparative-view'

import { GuidePanel } from './guide-panel'

export interface AnalysisFigureGuideProps {
  datasetId: string
  columnCount: number
  rowCount: number
  compareConfig: ComparativeViewConfig | null
  columns?: ChartColumn[]

  chartSpecReady: boolean
  onPromoteGuide?: (spec: ChartSpec) => void
  onNavigateGuide?: (href: string) => void
}

export function AnalysisFigureGuide({
  datasetId,
  columnCount,
  rowCount,
  compareConfig,
  columns,
  chartSpecReady,
  onPromoteGuide,
  onNavigateGuide,
}: AnalysisFigureGuideProps) {
  const compareConfigValid =
    compareConfig !== null &&
    validateComparativeViewConfig(compareConfig).length === 0

  const workflow = evaluateAnalysisToFigure({
    datasetId,
    columnCount,
    rowCount,
    compareConfigValid,
    chartSpecReady,
    embeddedBlockId: null,
  })

  function handleAccept(key: GuideAcceptKey) {
    if (key === 'promoteToChartSpec') {
      if (!compareConfig || !compareConfigValid) return
      onPromoteGuide?.(
        GUIDED_ACCEPTS.promoteToChartSpec(compareConfig, columns),
      )

      return
    }

    onNavigateGuide?.('/')
  }

  return <GuidePanel workflow={workflow} onAccept={handleAccept} />
}
