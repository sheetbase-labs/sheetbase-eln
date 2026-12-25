import { t } from '#/copy'

import type { Tone } from '#/components/ui/status'
import { statusWord } from '#/lib/status-words'
import { toneOf } from '#/lib/status-tone'

export interface ProtocolStatus {
  tone: Tone
  label: string
}

export function protocolStatus(status: string): ProtocolStatus {
  switch (status) {
    case 'active':
      return {
        tone: toneOf('in_force'),
        label: t('library.protocols.protocolsRegistryGrid.active'),
      }
    case 'under_review':
      return {
        tone: toneOf('under_review'),
        label: t('library.protocols.protocolsRegistryGrid.inReview'),
      }
    case 'draft':
      return {
        tone: toneOf('draft'),
        label: t('library.protocols.protocolsRegistryGrid.draft'),
      }
    case 'archived':
      return {
        tone: toneOf('archived'),
        label: t('library.protocols.protocolsRegistryGrid.archived'),
      }
    default:
      return {
        tone: 'none',
        label: statusWord(status),
      }
  }
}
