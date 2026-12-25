import { statusCategory } from '#/lib/record-workflows'
import { workflowStatusTone } from '#/lib/status-tone'
import type {
  StatusCategory,
  StoredWorkflow,
  WorkflowStatus,
} from '#/lib/record-workflows'
import type { Tone } from '#/components/ui/status'

interface Entry {
  label: string
  tone: Tone
  category: StatusCategory

  setBy: WorkflowStatus['setBy']
}

let byKind = new Map<string, Map<string, Entry>>()
let fallback: Map<string, Entry> | null = null
let version = 0
const listeners = new Set<() => void>()

function entries(workflow: StoredWorkflow): Map<string, Entry> {
  return new Map(
    workflow.record_workflow_statuses.map((s) => [
      s.key,
      {
        label: s.label,
        tone: workflowStatusTone({
          key: s.key,
          category: s.category,
          setBy: s.set_by ?? null,
        }),
        category: s.category,
        setBy: s.set_by ?? null,
      },
    ]),
  )
}

export function setWorkflowWords(workflows: readonly StoredWorkflow[]): void {
  byKind = new Map()
  fallback = null

  for (const workflow of workflows) {
    if (workflow.kind === null) fallback = entries(workflow)
    else byKind.set(workflow.kind, entries(workflow))
  }

  version += 1

  for (const listener of listeners) listener()
}

export function resetWorkflowWords(): void {
  setWorkflowWords([])
  version = 0
}

export function workflowStatusEntry(
  status: string,
  kind?: string | null,
): Entry | null {
  const own = kind ? byKind.get(kind) : undefined

  if (own) return own.get(status) ?? null

  return fallback?.get(status) ?? null
}

export function subscribeWorkflowWords(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const workflowWordsVersion = (): number => version

export function customStatusCategory(
  status: string,
  kind?: string | null,
): StatusCategory | null {
  return workflowStatusEntry(status, kind)?.category ?? null
}

export function statusIsIn(
  kind: string | null | undefined,
  status: string,
  category: StatusCategory,
  builtInKeys: readonly string[],
): boolean {
  const own = customStatusCategory(status, kind)

  return own === null ? builtInKeys.includes(status) : own === category
}

export function customWorkflowStatuses(
  kind: string,
): { key: string; label: string; tone: Tone; category: StatusCategory }[] {
  const own = byKind.get(kind) ?? fallback

  return own ? [...own].map(([key, entry]) => ({ key, ...entry })) : []
}

export function statusIsInAny(
  kind: string | null | undefined,
  status: string,
  categories: readonly StatusCategory[],
  builtInKeys: readonly string[],
): boolean {
  const own = customStatusCategory(status, kind)

  return own === null ? builtInKeys.includes(status) : categories.includes(own)
}

export function isCustomStatus(
  kind: string | null | undefined,
  status: string,
): boolean {
  return workflowStatusEntry(status, kind) !== null
}

export function statusSetBy(
  kind: string | null | undefined,
  status: string,
): WorkflowStatus['setBy'] {
  return workflowStatusEntry(status, kind)?.setBy ?? null
}

export function categoryOf(
  kind: string,
  status: string,
): StatusCategory | null {
  return (
    customStatusCategory(status, kind) ?? statusCategory(kind, status, null)
  )
}

export function isReturnedStatus(
  kind: string | null | undefined,
  status: string,
): boolean {
  const own = workflowStatusEntry(status, kind)

  return own === null ? status === 'returned' : own.setBy === 'return'
}

export function isPastSubmission(
  kind: string | null | undefined,
  status: string,
): boolean {
  return (
    statusIsInAny(
      kind,
      status,
      ['in_review', 'done'],
      ['in_review', 'returned', 'approved'],
    ) || isReturnedStatus(kind, status)
  )
}
