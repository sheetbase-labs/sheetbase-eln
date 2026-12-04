export const REPORT_TABS = ['build', 'preview', 'generated'] as const

export type ReportTab = (typeof REPORT_TABS)[number]
