/**
 * What a lab's own statuses are called and how they ring, kept where the
 * synchronous `statusWord` and `statusTone` can read them. The app loads the
 * workflows a lab wrote once (`WorkflowWordsSync`) and puts them here; a
 * workspace with none changes nothing, so built-in words stay exactly as they
 * were.
 */
import { CATEGORY_TONES, statusCategory } from '#/lib/record-workflows'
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
  /** What alone may put a record in the status: a review, a return, an approval or a signature. */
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
        tone: CATEGORY_TONES[s.category],
        category: s.category,
        setBy: s.set_by ?? null,
      },
    ]),
  )
}

/** Replaces what is known. Tells the screens that draw statuses to draw again. */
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

/** Forgets every lab status (for tests, and a workspace switch). */
export function resetWorkflowWords(): void {
  setWorkflowWords([])
  version = 0
}

/** The lab's own word and ring for a status, when its workflow names it. */
export function workflowStatusEntry(
  status: string,
  kind?: string | null,
): Entry | null {
  const own = kind ? byKind.get(kind) : undefined

  if (own) return own.get(status) ?? null

  // A kind without its own workflow follows the workspace default.
  return fallback?.get(status) ?? null
}

export function subscribeWorkflowWords(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const workflowWordsVersion = (): number => version

/** The category a lab's own workflow gives a status; null when it has none (the built-in ones read as before). */
export function customStatusCategory(
  status: string,
  kind?: string | null,
): StatusCategory | null {
  return workflowStatusEntry(status, kind)?.category ?? null
}

/**
 * Whether a record's status is in a category. A lab's own workflow decides by
 * category; the built-in workflows keep deciding by the keys they have always
 * used, so nothing changes until a lab writes its own.
 */
export function statusIsIn(
  kind: string | null | undefined,
  status: string,
  category: StatusCategory,
  builtInKeys: readonly string[],
): boolean {
  const own = customStatusCategory(status, kind)

  return own === null ? builtInKeys.includes(status) : own === category
}

/** The statuses a lab's own workflow gives a kind, in order; empty when it has none. */
export function customWorkflowStatuses(
  kind: string,
): { key: string; label: string; tone: Tone; category: StatusCategory }[] {
  const own = byKind.get(kind) ?? fallback

  return own ? [...own].map(([key, entry]) => ({ key, ...entry })) : []
}

/**
 * Whether a record's status is in any of the categories. The same rule as
 * `statusIsIn`: a lab's own workflow decides by category, the built-in words
 * decide by their keys.
 */
export function statusIsInAny(
  kind: string | null | undefined,
  status: string,
  categories: readonly StatusCategory[],
  builtInKeys: readonly string[],
): boolean {
  const own = customStatusCategory(status, kind)

  return own === null ? builtInKeys.includes(status) : categories.includes(own)
}

/** Whether a lab's own workflow names the status, so the lab's categories decide. */
export function isCustomStatus(
  kind: string | null | undefined,
  status: string,
): boolean {
  return workflowStatusEntry(status, kind) !== null
}

/**
 * Whether a status is one only a review, a return, an approval or a signature
 * sets, in a lab's own workflow. The built-in words (`in_review`, `returned`,
 * `approved`) are told apart by the callers that know them.
 */
export function statusSetBy(
  kind: string | null | undefined,
  status: string,
): WorkflowStatus['setBy'] {
  return workflowStatusEntry(status, kind)?.setBy ?? null
}

/**
 * The category of a record's status: a lab's own workflow first, then what the
 * built-in words mean. Kinds with no workflow (samples, materials, files) have
 * none.
 */
export function categoryOf(
  kind: string,
  status: string,
): StatusCategory | null {
  return (
    customStatusCategory(status, kind) ?? statusCategory(kind, status, null)
  )
}

/** Whether a status is the one a review's request for changes sets: `returned`, or the lab's own status marked as set by a return. */
export function isReturnedStatus(
  kind: string | null | undefined,
  status: string,
): boolean {
  const own = workflowStatusEntry(status, kind)

  return own === null ? status === 'returned' : own.setBy === 'return'
}

/** Whether a record has been sent for review: in review, done, or handed back. */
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
