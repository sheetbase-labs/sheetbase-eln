import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchGenerations,
  fetchReport,
  generateReport,
  isPermissionDenied,
  reportKeys,
} from '#/lib/reports'
import type { ReportDetail, ReportGeneration } from '#/lib/reports'
import { t } from '#/copy'

import type { DownloadFormat } from './download-menu'
import { reportScope } from './use-report-edits'

/** Starts the download of a saved copy. */
export function downloadSavedCopy(id: string, format: DownloadFormat): void {
  const link = document.createElement('a')

  link.href = `/api/export/report-generation/${id}?format=${format}`
  link.download = ''
  document.body.append(link)
  link.click()
  link.remove()
}

/** The saved copy that still holds what the report says now. */
export function currentCopy(
  report: Pick<ReportDetail, 'updatedAt'>,
  copies: readonly ReportGeneration[],
): ReportGeneration | undefined {
  const latest = copies.at(0)

  return latest &&
    Date.parse(latest.generatedAt) >= Date.parse(report.updatedAt)
    ? latest
    : undefined
}

/**
 * Downloads the report as it stands. A copy of what was downloaded is kept,
 * and used again until the report changes.
 */
export function useReportDownload(
  report: ReportDetail | null | undefined,
  workspaceId: string,
  canGenerate: boolean,
) {
  const queryClient = useQueryClient()
  const definitionId = report?.definitionId ?? ''

  const copies = useQuery({
    queryKey: reportKeys.generations(definitionId),
    enabled: definitionId !== '',
    queryFn: () => fetchGenerations(notebookDataClient, definitionId),
  })

  const saved = copies.data ?? []

  const download = useMutation({
    // After any edit that is still being saved, so it is in the copy.
    scope: reportScope(report?.recordId),
    mutationFn: async (format: DownloadFormat) => {
      const [now, made] = await Promise.all([
        fetchReport(notebookDataClient, report?.recordId ?? ''),
        fetchGenerations(notebookDataClient, definitionId),
      ])

      const copy =
        (now ? currentCopy(now, made) : undefined) ??
        (canGenerate
          ? await generateReport(notebookDataClient, {
              workspaceId,
              definitionId,
            })
          : made.at(0))

      if (copy) downloadSavedCopy(copy.id, format)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: reportKeys.generations(definitionId),
      })
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })
    },
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.download.denied')
          : t('projects.reports.download.failed'),
      ),
  })

  return {
    copies: saved,
    pending: download.isPending,
    available: canGenerate || saved.length > 0,
    download: (format: DownloadFormat) => download.mutate(format),
  }
}
