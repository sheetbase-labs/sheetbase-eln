import type { Tone } from '#/components/ui/status'

export type ProjectRow = {
  uuid: string

  id: string
  name: string
  client: string
  modality: string
  stage: string
  lead: string
  leadUserId?: string | null
  revision?: string
  experiments: number
  status: { tone: Tone; label: string }
  archived?: boolean
  updated: number
  started?: string
  milestone?: string
  memberSummary?: string
  protocol?: string
  agreement?: string
  defaultReviewer?: string
  clientAccess?: string
}
