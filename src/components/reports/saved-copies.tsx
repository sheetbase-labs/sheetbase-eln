import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { InspectorSection } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import type { NotebookRecord } from '#/lib/notebook-data'
import { fetchSavedReport, fingerprint, reportKeys } from '#/lib/reports'
import type { ReportGeneration } from '#/lib/reports'
import { useUserNames } from '#/lib/user-names'
import { t } from '#/copy'

import { DownloadMenu } from './download-menu'
import { ReportDocument } from './report-document'
import { downloadSavedCopy } from './use-report-download'

const FIRST_SHOWN = 3

/** The copies people downloaded, each kept as it was. */
export function SavedCopies({
  record,
  copies,
}: {
  record: NotebookRecord
  copies: readonly ReportGeneration[]
}) {
  const [open, setOpen] = useState<ReportGeneration | null>(null)
  const [all, setAll] = useState(false)
  const names = useUserNames(copies.map((copy) => copy.actorUserId))

  return (
    <InspectorSection title={t('projects.reports.copies.title')}>
      {copies.length === 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.reports.copies.empty')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {copies.slice(0, all ? undefined : FIRST_SHOWN).map((copy) => (
            <li key={copy.id}>
              <Button
                variant="quiet"
                size="sm"
                className="-ml-2 max-w-full"
                onClick={() => setOpen(copy)}
              >
                {formatDate(copy.generatedAt, { time: true })}
              </Button>
              <p className="m-0 truncate text-label text-fg-muted">
                {names.userLabel(copy.actorUserId)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!all && copies.length > FIRST_SHOWN ? (
        <Button size="sm" className="mt-2" onClick={() => setAll(true)}>
          {t('projects.reports.copies.showAll', { n: copies.length })}
        </Button>
      ) : null}
      <SavedCopyDialog
        record={record}
        copy={open}
        onClose={() => setOpen(null)}
      />
    </InspectorSection>
  )
}

function SavedCopyDialog({
  record,
  copy,
  onClose,
}: {
  record: NotebookRecord
  copy: ReportGeneration | null
  onClose: () => void
}) {
  const content = useQuery({
    queryKey: [...reportKeys.all, 'saved-copy', copy?.id],
    enabled: copy !== null,
    staleTime: Infinity,
    queryFn: () => fetchSavedReport(notebookDataClient, copy?.id ?? ''),
  })

  return (
    <Dialog open={copy !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="h-[min(860px,calc(100vh-48px))] w-[min(900px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.reports.copies.viewer', {
            date: copy ? formatDate(copy.generatedAt, { time: true }) : '',
          })}
          description={t('projects.reports.copies.fingerprint', {
            code: copy ? fingerprint(copy.checksum) : '',
          })}
        />
        <DialogBody className="min-h-0 flex-1 overflow-auto">
          {content.isPending ? <Skeleton className="h-60" /> : null}
          {content.isError || content.data === null ? (
            <Notice tone="bad" title={t('projects.reports.copies.failed')} />
          ) : null}
          {content.data ? (
            <ReportDocument
              record={{ ...record, title: content.data.title }}
              sections={content.data.sections}
              editing={null}
            />
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('projects.reports.copies.close')}
          </DialogClose>
          {copy ? (
            <DownloadMenu
              onDownload={(format) => downloadSavedCopy(copy.id, format)}
            />
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
