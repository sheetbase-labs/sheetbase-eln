import { useState } from 'react'

import type { NotebookBlock as NotebookBlockDomain } from '#/lib/notebook-data'
import {
  notebookOutline,
  notebookSectionSpans,
  sectionSpanHidesContent,
} from '#/lib/notebook-outline'

export function useNotebookOutline({
  recordId,
  historicalRevisionId,
  canvasBlocks,
}: {
  recordId: string
  historicalRevisionId: string | undefined
  canvasBlocks: NotebookBlockDomain[]
}) {
  const [hasUnsavedWork, setHasUnsavedWork] = useState(false)

  const [collapsedSections, setCollapsedSections] = useState<
    ReadonlySet<string>
  >(() => new Set<string>())

  const [viewIdentity, setViewIdentity] = useState({
    recordId,
    historicalRevisionId,
  })

  if (
    viewIdentity.recordId !== recordId ||
    viewIdentity.historicalRevisionId !== historicalRevisionId
  ) {
    setViewIdentity({ recordId, historicalRevisionId })
    setHasUnsavedWork(false)
    setCollapsedSections(new Set())
  }

  const toggleSection = (anchorId: string) => {
    setCollapsedSections((current) => {
      const next = new Set(current)

      if (next.has(anchorId)) next.delete(anchorId)
      else next.add(anchorId)

      return next
    })
  }

  const outlineControls = {
    collapsedSections,
    onToggleSection: toggleSection,
    onExpandAllSections: () => setCollapsedSections(new Set()),
    onCollapseAllSections: () => {
      const spans = notebookSectionSpans(canvasBlocks)
      setCollapsedSections(
        new Set(
          notebookOutline(canvasBlocks)
            .filter((entry) => {
              const span = spans.get(entry.anchorId)

              return !!span && sectionSpanHidesContent(span)
            })
            .map((entry) => entry.anchorId),
        ),
      )
    },
  }

  return {
    hasUnsavedWork,
    setHasUnsavedWork,
    collapsedSections,
    outlineControls,
  }
}
