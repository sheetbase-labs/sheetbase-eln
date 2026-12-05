import { z } from 'zod'

import { t } from '#/copy'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'

export interface AnalysisRow {
  id: string
  kind: 'chart' | 'statistics'

  identifier: string

  citeKey: string
  name: string

  detail: string
  ownerId: string
  version: number
  updatedAt: string
  datasetId: string | undefined
}

export const ANALYSIS_MODES = [
  {
    mode: 'chart',
    label: t('data.analysisList.chart'),
    start: t('data.analysisList.startChart'),
    body: t('data.analysisList.figureFromDatasetSnapshot'),
  },
  {
    mode: 'analyse',
    label: t('data.analysisList.analyse'),
    start: t('data.analysisList.startAnalyse'),
    body: t('data.analysisList.statisticsAssumptionChecks'),
  },
  {
    mode: 'compare',
    label: t('data.analysisList.compare'),
    start: t('data.analysisList.startCompare'),
    body: t('data.analysisList.twoSnapshotsSideSide'),
  },
] as const

const KIND_LABEL: Record<AnalysisRow['kind'], string> = {
  chart: t('data.analysisList.chart'),
  statistics: t('data.analysisList.statistics'),
}

export function tabLabelFor(tab: 'mine' | 'cited' | 'drafts'): string {
  return tab === 'cited'
    ? t('data.analysisList.citedRecords')
    : tab === 'mine'
      ? t('data.analysisList.mine')
      : t('data.analysisList.drafts')
}

export function kindLabel(row: AnalysisRow): string {
  return `${KIND_LABEL[row.kind]} · ${row.detail}`
}

export interface AnalysisEmptyCopy {
  title: string
  body: string
}

export function emptyCopyFor(
  needle: string,
  rowCount: number,
  tab: 'mine' | 'cited' | 'drafts' | undefined,
): AnalysisEmptyCopy {
  if (needle)
    return {
      title: t('data.analysisList.analysesMatch'),
      body: t('data.analysisList.analysisIdNameKind'),
    }

  if (rowCount > 0 && tab === 'cited')
    return {
      title: t('data.analysisList.analysesCitedRecords'),
      body: t('data.analysisList.analysisAppearsHereOnce'),
    }

  if (rowCount > 0 && tab === 'mine')
    return {
      title: t('data.analysisList.analysesOwn'),
      body: t('data.analysisList.haveSavedAnalysisWorkspace'),
    }

  if (rowCount > 0 && tab === 'drafts')
    return {
      title: t('data.analysisList.draftAnalyses'),
      body: t('data.analysisList.everyAnalysisWorkspaceHas'),
    }

  return {
    title: t('data.analysisList.analysesYet'),
    body: t('data.analysisList.analysisReadsPinnedDataset'),
  }
}

const statisticSummarySchema = z.object({
  kind: z.string().optional(),
  datasets: z.array(z.object({ datasetId: z.string().optional() })).optional(),
})

export interface StatisticSummary {
  kindLabel: string
  datasetId: string | undefined
}

export function statisticSummary(
  saved: AnalysisDefinitionWire,
): StatisticSummary {
  const parsed = statisticSummarySchema.safeParse(saved.definition)
  const summary = parsed.success ? parsed.data : {}

  return {
    kindLabel:
      summary.kind === 'curve'
        ? t('data.analysisList.doseResponseCurve')
        : summary.kind === 'comparison'
          ? t('data.analysisList.groupComparison')
          : summary.kind === 'survival'
            ? t('data.analysisList.survivalCurve')
            : (summary.kind ?? 'analysis'),
    datasetId: summary.datasets?.at(0)?.datasetId,
  }
}
