/** Backup cards in the browser: which actions are ours, how they run, their words. */
import { isBackupAction } from './cards'
import type { BackupAction, BackupProposeToolName } from './cards'
import { defineAssistant } from '../define'

const words = (key: string) => `features.backups.cards.${key}`

export const assistant = defineAssistant<BackupAction, BackupProposeToolName>()(
  {
    isAction: isBackupAction,
    async run(client, action) {
      // Backup jobs load only when a card's button is pressed.
      const { runBackupAction } = await import('./cards-run')

      return runBackupAction(client, action)
    },
    cardWords: {
      'backups.settings': words('settings'),
      'backups.run': words('run'),
    },
  },
)
