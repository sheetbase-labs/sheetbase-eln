import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { SaveResult } from '#/components/notebook/block-editor'
import { toast } from '#/components/ui/sonner'
import { validateBlock } from '#/lib/blocks'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import type { NotebookBlock } from '#/lib/notebook-data'
import { contentOf } from '#/lib/report-blocks'
import { evidenceChoice, resultKey } from '#/lib/report-evidence'
import type { EvidenceItem, EvidenceRecord } from '#/lib/report-evidence'
import {
  addComparisonSection,
  addEvidenceSection,
  addTextSection,
  bindEvidence,
  compareRecords,
  fetchReport,
  isPermissionDenied,
  placeId,
  removeSection,
  renameSection,
  reorderSections,
  reportKeys,
  updateReport,
} from '#/lib/reports'
import {
  addBlockSection,
  restoreSection,
  saveBlockSection,
} from '#/lib/report-writing'
import type {
  EvidenceChoice,
  ReportDetail,
  ReportSection,
  SectionContentBlock,
} from '#/lib/reports'
import { t } from '#/copy'

export interface ReportEdits {
  retitle: (change: { title?: string; subtitle?: string }) => void
  /** Gives a result another heading. */
  rename: (sectionId: string, title: string) => void
  write: (
    sectionId: string,
    payload: NotebookBlock['payload'],
  ) => Promise<SaveResult<NotebookBlock['payload']>>
  /** Puts a block in at a place and says which section it became. */
  insert: (content: SectionContentBlock, index: number) => Promise<string>
  /** Puts a section in as it was, or a second copy of one. */
  restore: (section: ReportSection, index: number) => Promise<string>
  move: (sectionId: string, index: number) => Promise<void>
  remove: (sectionId: string) => Promise<void>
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
  /** Results on their way into the report, so they can't be added twice. */
  addingResults: readonly string[]
}

type Show = (report: ReportDetail) => ReportDetail

interface Change<Saved> {
  /** What the page shows straight away, before the save is back. */
  show?: Show
  save: () => Promise<Saved>
  /** What the page shows once it is saved. */
  saved?: (saved: Saved) => Show
}

/** Edits and downloads of one report run in turn, never past each other. */
export const reportScope = (recordId: string | undefined) => ({
  id: `report-${recordId ?? ''}`,
})

const withSections =
  (change: (sections: ReportSection[]) => ReportSection[]): Show =>
  (report) => ({ ...report, sections: change(report.sections) })

/** Puts in what the server holds now for a section. */
const showSection = (saved: ReportSection): Show =>
  withSections((sections) =>
    sections.map((section) => (section.id === saved.id ? saved : section)),
  )

const showNewSection = (saved: ReportSection): Show =>
  withSections((sections) => {
    const rest = sections.filter((section) => section.id !== saved.id)

    return [
      ...rest.slice(0, saved.position),
      saved,
      ...rest.slice(saved.position),
    ]
  })

const inOrder = (ids: readonly string[]): Show =>
  withSections((sections) =>
    ids.flatMap((id) => sections.find((section) => section.id === id) ?? []),
  )

/** Every change a person makes on the report page, shown at once and saved. */
export function useReportEdits(
  report: ReportDetail,
  workspaceId: string,
): ReportEdits {
  const queryClient = useQueryClient()
  const queryKey = reportKeys.detail(report.recordId)
  const [insertAt, setInsertAt] = useState<number | null>(null)
  const [addingResults, setAddingResults] = useState<string[]>([])
  const waiting = useRef(0)
  const where = { workspaceId, definitionId: report.definitionId }

  const latest = () =>
    queryClient.getQueryData<ReportDetail | null>(queryKey) ?? report

  const show = (apply: Show) =>
    queryClient.setQueryData<ReportDetail | null>(queryKey, (current) =>
      current ? apply(current) : current,
    )

  const runner = useMutation({
    // One after the other, so a quick second move starts from the first.
    scope: reportScope(report.recordId),
    mutationFn: async (run: () => Promise<void>) => run(),
    onSettled: (_data, error) => {
      waiting.current -= 1
      void queryClient.invalidateQueries({ queryKey: reportKeys.list })

      // What the page shows came back with each save; a refusal starts again.
      if (error && waiting.current === 0)
        void queryClient.invalidateQueries({ queryKey })
    },
  })

  /** Shows a change at once, saves it in turn and shows what was saved. */
  async function change<Saved>(input: Change<Saved>): Promise<Saved> {
    waiting.current += 1
    await queryClient.cancelQueries({ queryKey })

    if (input.show) show(input.show)

    const saved: Saved[] = []

    await runner.mutateAsync(async () => {
      const value = await input.save()

      if (input.saved) show(input.saved(value))
      saved.push(value)
    })

    return saved[0]
  }

  /** For a change made outside the document, which has no place to say so. */
  const orSay = (work: Promise<unknown>, failed: string) =>
    work.catch((error: Error) => {
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.builder.changeDenied')
          : failed,
      )
    })

  const add = (make: () => Promise<ReportSection>) =>
    change({ save: make, saved: showNewSection })

  async function write(
    sectionId: string,
    payload: NotebookBlock['payload'],
  ): Promise<SaveResult<NotebookBlock['payload']>> {
    const find = () =>
      latest().sections.find((section) => section.id === sectionId)

    const type = contentOf(find())?.type

    if (!type) return { ok: true }

    const valid = validateBlock({ type, payload })

    if (!valid.ok)
      return {
        ok: false,
        kind: 'validation',
        message: valid.errors.map((error) => error.message).join('; '),
      }

    try {
      await change({
        save: () =>
          saveBlockSection(notebookDataClient, {
            workspaceId,
            sectionId,
            content: { type, payload },
            // Read when its turn comes, after the saves before it.
            expectedVersion: find()?.version ?? 1,
          }),
        saved: showSection,
      })

      return { ok: true }
    } catch (error) {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        const fresh = await queryClient.fetchQuery({
          queryKey,
          queryFn: () => fetchReport(notebookDataClient, report.recordId),
          staleTime: 0,
        })

        return {
          ok: false,
          kind: 'conflict',
          message: t('projects.reports.section.conflict'),
          serverValue:
            contentOf(fresh?.sections.find(({ id }) => id === sectionId))
              ?.payload ?? payload,
        }
      }

      const refused =
        error instanceof DataClientError &&
        (error.code === 'validation_error' || error.status === 400)

      return {
        ok: false,
        kind: refused ? 'validation' : 'transient',
        message:
          error instanceof Error && !isPermissionDenied(error)
            ? error.message
            : t('projects.reports.builder.changeDenied'),
      }
    }
  }

  return {
    insertAt,
    setInsertAt,
    addingResults,
    write,
    retitle: (next) =>
      void orSay(
        change({
          show: (current) => ({ ...current, ...next }),
          save: () => updateReport(notebookDataClient, { ...where, ...next }),
        }),
        t('projects.reports.section.saveFailed'),
      ),
    rename: (sectionId, title) =>
      void orSay(
        change({
          show: withSections((sections) =>
            sections.map((section) =>
              section.id === sectionId ? { ...section, title } : section,
            ),
          ),
          save: () =>
            renameSection(notebookDataClient, {
              workspaceId,
              sectionId,
              title,
            }),
          saved: showSection,
        }),
        t('projects.reports.section.saveFailed'),
      ),
    insert: async (content, index) =>
      (
        await add(() =>
          addBlockSection(notebookDataClient, {
            ...where,
            content,
            position: index,
          }),
        )
      ).id,
    restore: async (section, index) =>
      (
        await add(() =>
          restoreSection(notebookDataClient, {
            ...where,
            section,
            position: index,
          }),
        )
      ).id,
    move: async (sectionId, index) => {
      const ids = placeId(
        latest().sections.map((section) => section.id),
        sectionId,
        index,
      )

      await change({
        show: inOrder(ids),
        save: () =>
          reorderSections(notebookDataClient, { ...where, sectionIds: ids }),
      })
    },
    remove: async (sectionId) => {
      await change({
        show: withSections((sections) =>
          sections.filter((section) => section.id !== sectionId),
        ),
        save: () =>
          removeSection(notebookDataClient, { workspaceId, sectionId }),
      })
    },
    addWritten: (section, index) =>
      void orSay(
        add(() =>
          addTextSection(notebookDataClient, {
            ...where,
            title: section.title,
            body: section.text,
            position: index,
          }),
        ),
        t('projects.reports.section.addFailed'),
      ),
    addResult: (record, item) => {
      const key = resultKey(record.id, item.blockId)

      setAddingResults((ids) => [...ids, key])
      void orSay(
        add(() =>
          addEvidenceSection(notebookDataClient, {
            ...where,
            title: item.label.slice(0, 300),
            evidence: evidenceChoice(record, item),
            position: insertAt,
          }),
        ),
        t('projects.reports.section.addFailed'),
      ).finally(() => setAddingResults((ids) => ids.filter((id) => id !== key)))

      // The next one goes after this one, not before it.
      if (insertAt !== null) setInsertAt(insertAt + 1)
    },
    compare: (section, recordIds, index) =>
      void orSay(
        section
          ? change({
              save: () =>
                compareRecords(notebookDataClient, {
                  workspaceId,
                  sectionId: section.id,
                  recordIds,
                }),
              saved: showSection,
            })
          : add(() =>
              addComparisonSection(notebookDataClient, {
                ...where,
                title: t('projects.reports.compare.sectionTitle'),
                recordIds,
                position: index,
              }),
            ),
        t('projects.reports.compare.failed'),
      ),
    update: (section, evidence) =>
      void orSay(
        change({
          save: () =>
            bindEvidence(notebookDataClient, {
              workspaceId,
              sectionId: section.id,
              evidence,
            }),
          saved: showSection,
        }).then(() =>
          toast(
            t('projects.reports.section.updated', {
              version: evidence.revisionVersion,
            }),
          ),
        ),
        t('projects.reports.section.saveFailed'),
      ),
  }
}
