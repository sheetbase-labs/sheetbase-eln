import { t } from '#/copy'

import type { Tone } from '#/components/ui/status'
import { statusWord } from '#/lib/status-words'

export interface ProtocolStatus {
  tone: Tone
  label: string
}

export function protocolStatus(status: string): ProtocolStatus {
  switch (status) {
    case 'active':
      return {
        tone: 'ok',
        label: t('library.protocols.protocolsRegistryGrid.active'),
      }
    case 'under_review':
      return {
        tone: 'review',
        label: t('library.protocols.protocolsRegistryGrid.inReview'),
      }
    case 'draft':
      return {
        tone: 'draft',
        label: t('library.protocols.protocolsRegistryGrid.draft'),
      }
    case 'archived':
      return {
        tone: 'stored',
        label: t('library.protocols.protocolsRegistryGrid.archived'),
      }
    default:
      return {
        tone: 'none',
        label: statusWord(status),
      }
  }
}
