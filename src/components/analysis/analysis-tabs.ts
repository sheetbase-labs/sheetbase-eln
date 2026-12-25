import { z } from 'zod'
import { t } from '#/copy'

const ANALYSIS_TABS = ['data', 'diagnostics', 'versions'] as const

type Tab = (typeof ANALYSIS_TABS)[number]

export type AnalysisTab = Tab

export function analysisTabItems(
  rowCount: number,
  version: number,
): { key: Tab; label: string; count?: number }[] {
  return [
    { key: 'data', label: t('data.analysisDocument.data'), count: rowCount },
    { key: 'diagnostics', label: t('data.analysisDocument.diagnostics') },
    {
      key: 'versions',
      label: t('data.analysisDocument.versions'),
      count: version,
    },
  ]
}

export function isAnalysisTab(value: string): value is Tab {
  return z.enum(ANALYSIS_TABS).safeParse(value).success
}
