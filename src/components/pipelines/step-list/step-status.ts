import { t } from '#/copy'
import type { Tone } from '#/components/ui/status'
import { toneOf } from '#/lib/status-tone'

interface StateStatus {
  tone: Tone
  label: string
}

export function runStateStatus(
  state:
    | 'done'
    | 'failed'
    | 'waiting'
    | 'running'
    | 'not_started'
    | 'new'
    | undefined,
  version: number | undefined,
): StateStatus {
  switch (state) {
    case 'done':
      return { tone: 'ok', label: t('data.stepList.statePassed') }
    case 'failed':
      return { tone: 'bad', label: t('data.stepList.stateFailed') }
    case 'waiting':
      return { tone: toneOf('waiting'), label: t('data.stepList.stateWaiting') }
    case 'running':
      return { tone: 'progress', label: t('data.stepList.stateRunning') }
    case 'new':
      return {
        tone: 'draft',
        label: t('data.stepList.stateNewIn', { version: version ?? 0 }),
      }
    default:
      return { tone: 'none', label: t('data.stepList.stateNotYet') }
  }
}
