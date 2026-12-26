import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { evidenceChoice, resultKey } from '#/lib/report-evidence'
import type { EvidenceItem, EvidenceRecord } from '#/lib/report-evidence'
import {
  addComparisonSection,
  addEvidenceSection,
  addTextSection,
  bindEvidence,
  compareRecords,
  isPermissionDenied,
  placeId,
  removeSection,
  reorderSections,
  reportKeys,
  restoreSection,
  updateReport,
  updateSection,
} from '#/lib/reports'
import type { EvidenceChoice, ReportDetail, ReportSection } from '#/lib/reports'
import { t } from '#/copy'

export interface ReportEdits {
  retitle: (change: { title?: string; subtitle?: string }) => void
  rename: (sectionId: string, title: string) => void
  write: (sectionId: string, body: string) => Promise<void>
  move: (sectionId: string, index: number) => void
  remove: (section: ReportSection) => void
  addText: (index: number) => void
  addResult: (record: EvidenceRecord, item: EvidenceItem) => void
  /** Makes a comparison at a place, or changes what one compares. */
  compare: (
    section: ReportSection | null,
    recordIds: string[],
    index: number | null,
  ) => void
  addWritten: (
    section: { title: string; text: string },
    index: number | null,
  ) => void
  update: (section: ReportSection, evidence: EvidenceChoice) => void
  /** Where the next result goes; null for the end of the report. */
  insertAt: number | null
  setInsertAt: (index: number | null) => void
  /** The section that was just added, so its title is ready to type over. */
  newSectionId: string | null
  /** Results on their way into the report, so they can't be added twice. */
  addingResults: readonly string[]
}

interface Change<Saved> {
  /** What the page shows straight away, before the save is back. */
  show?: (report: ReportDetail) => ReportDetail
  save: () => Promise<Saved>
  failed: string
  /** Its own field says that it failed. */
  quiet?: boolean
}

/** Edits and downloads of one report run in turn, never past each other. */
export const reportScope = (recordId: string | undefined) => ({
  id: `report-${recordId ?? ''}`,
})

const patchSection =
  (id: string, change: Partial<ReportSection>) =>
  (report: ReportDetail): ReportDetail => ({
    ...report,
    sections: report.sections.map((section) =>
      section.id === id ? { ...section, ...change } : section,
    ),
  })

function inOrder(report: ReportDetail, ids: readonly string[]): ReportDetail {
  return {
    ...report,
    sections: ids.flatMap(
      (id) => report.sections.find((section) => section.id === id) ?? [],
    ),
  }
}

/** Every change a person makes on the report page, shown at once and saved. */
export function useReportEdits(
  report: ReportDetail | null | undefined,
  workspaceId: string,
): ReportEdits {
  const queryClient = useQueryClient()
  const queryKey = reportKeys.detail(report?.recordId ?? '')
  const [insertAt, setInsertAt] = useState<number | null>(null)
  const [newSectionId, setNewSectionId] = useState<string | null>(null)
  const [addingResults, setAddingResults] = useState<string[]>([])

  const where = {
    workspaceId,
    definitionId: report?.definitionId ?? '',
  }

  const change = useMutation({
    // One after the other, so a quick second move starts from the first.
    scope: reportScope(report?.recordId),
    mutationFn: async (input: Change<ReportSection | string | void>) => {
      await input.save()
    },
    onMutate: async (input) => {
      if (!input.show) return
      const { show } = input

      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData<ReportDetail | null>(queryKey, (current) =>
        current ? show(current) : current,
      )
    },
    onError: (error: Error, input) => {
      if (input.quiet) return
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.changeDenied')
          : input.failed,
      )
    },
    // The next change waits for this one to be read back.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })

      return queryClient.invalidateQueries({ queryKey })
    },
  })

  /** A new section starts at the end; this puts it where it was asked for. */
  const place = async (id: string, index: number | null) => {
    const ids =
      queryClient
        .getQueryData<ReportDetail | null>(queryKey)
        ?.sections.map((section) => section.id) ?? []

    if (index === null || index >= ids.length) return
    await reorderSections(notebookDataClient, {
      ...where,
      sectionIds: placeId(ids, id, index),
    })
  }

  const add = (
    make: () => Promise<{ id: string }>,
    index: number | null,
    options: { rename?: boolean; onSettled?: () => void } = {},
  ) =>
    change.mutate(
      {
        save: async () => {
          const { id } = await make()

          await place(id, index)

          if (options.rename) setNewSectionId(id)
        },
        failed: t('projects.reports.section.addFailed'),
      },
      { onSettled: options.onSettled },
    )

  return {
    insertAt,
    setInsertAt,
    newSectionId,
    retitle: (next) =>
      change.mutate({
        show: (current) => ({ ...current, ...next }),
        save: () => updateReport(notebookDataClient, { ...where, ...next }),
        failed: t('projects.reports.section.saveFailed'),
      }),
    rename: (sectionId, title) =>
      change.mutate({
        show: patchSection(sectionId, { title }),
        save: () =>
          updateSection(notebookDataClient, { workspaceId, sectionId, title }),
        failed: t('projects.reports.section.saveFailed'),
      }),
    write: async (sectionId, body) => {
      await change.mutateAsync({
        show: patchSection(sectionId, { description: body }),
        save: () =>
          updateSection(notebookDataClient, { workspaceId, sectionId, body }),
        failed: t('projects.reports.section.saveFailed'),
        quiet: true,
      })
    },
    move: (sectionId, index) => {
      const ids = placeId(
        (report?.sections ?? []).map((section) => section.id),
        sectionId,
        index,
      )

      change.mutate({
        show: (current) => inOrder(current, ids),
        save: () =>
          reorderSections(notebookDataClient, { ...where, sectionIds: ids }),
        failed: t('projects.reports.section.moveFailed'),
      })
    },
    remove: (section) => {
      const index = report?.sections.findIndex(({ id }) => id === section.id)

      change.mutate(
        {
          show: (current) => ({
            ...current,
            sections: current.sections.filter(({ id }) => id !== section.id),
          }),
          save: () =>
            removeSection(notebookDataClient, {
              workspaceId,
              sectionId: section.id,
            }),
          failed: t('projects.reports.section.removeFailed'),
        },
        {
          onSuccess: () =>
            toast(t('projects.reports.section.removed'), {
              action: {
                label: t('common.actions.undo'),
                onClick: () =>
                  add(
                    () =>
                      restoreSection(notebookDataClient, { ...where, section }),
                    index ?? null,
                  ),
              },
            }),
        },
      )
    },
    addText: (index) =>
      add(
        () =>
          addTextSection(notebookDataClient, {
            ...where,
            title: t('projects.reports.section.newTitle'),
          }),
        index,
        { rename: true },
      ),
    addWritten: (section, index) =>
      add(
        () =>
          addTextSection(notebookDataClient, {
            ...where,
            title: section.title,
            body: section.text,
          }),
        index,
      ),
    addingResults,
    addResult: (record, item) => {
      const key = resultKey(record.id, item.blockId)

      setAddingResults((ids) => [...ids, key])
      add(
        () =>
          addEvidenceSection(notebookDataClient, {
            ...where,
            title: item.label.slice(0, 300),
            evidence: evidenceChoice(record, item),
          }),
        insertAt,
        {
          onSettled: () =>
            setAddingResults((ids) => ids.filter((id) => id !== key)),
        },
      )

      // The next one goes after this one, not before it.
      if (insertAt !== null) setInsertAt(insertAt + 1)
    },
    compare: (section, recordIds, index) => {
      if (section)
        change.mutate({
          save: () =>
            compareRecords(notebookDataClient, {
              workspaceId,
              sectionId: section.id,
              recordIds,
            }),
          failed: t('projects.reports.compare.failed'),
        })
      else
        add(
          () =>
            addComparisonSection(notebookDataClient, {
              ...where,
              title: t('projects.reports.compare.sectionTitle'),
              recordIds,
            }),
          index,
        )
    },
    update: (section, evidence) =>
      change.mutate(
        {
          save: () =>
            bindEvidence(notebookDataClient, {
              workspaceId,
              sectionId: section.id,
              evidence,
            }),
          failed: t('projects.reports.section.saveFailed'),
        },
        {
          onSuccess: () =>
            toast(
              t('projects.reports.section.updated', {
                version: evidence.revisionVersion,
              }),
            ),
        },
      ),
  }
}
