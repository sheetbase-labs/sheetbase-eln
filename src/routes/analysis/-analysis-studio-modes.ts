import { z } from 'zod'

import { t } from '#/copy'

export const STUDIO_MODES = ['chart', 'analyse', 'compare'] as const

export const studioModeSchema = z.enum(STUDIO_MODES)

export type StudioMode = z.infer<typeof studioModeSchema>

export const STUDIO_MODE_LABEL: Record<StudioMode, string> = {
  chart: t('data.analysisStudio.chartBuilder'),
  analyse: t('data.analysisStudio.analyse'),
  compare: t('data.analysisStudio.compare'),
}
