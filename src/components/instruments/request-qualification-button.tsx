import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import { requestInstrumentQualification } from '#/lib/instrument-qualification-requests'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'

export function RequestQualificationButton({
  instrumentId,
  instrumentName,
  alreadyRequested = false,
  onRequested,
  size = 'sm',
}: {
  instrumentId: string
  instrumentName: string

  alreadyRequested?: boolean

  onRequested?: () => void
  size?: 'sm' | 'md'
}) {
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)

  async function request() {
    setPending(true)

    try {
      await requestInstrumentQualification(notebookDataClient, { instrumentId })
      setSent(true)
      onRequested?.()
      toast(
        t(
          'library.instruments.requestQualificationButton.qualificationRequested',
        ),
        {
          description: t(
            'library.instruments.requestQualificationButton.theWorkspaceOwnersHaveBeen',
            { instrumentName },
          ),
        },
      )
    } catch (error) {
      toast(
        t(
          'library.instruments.requestQualificationButton.couldNotRequestTheQualification',
        ),
        {
          description:
            error instanceof Error
              ? error.message
              : t(
                  'library.instruments.requestQualificationButton.theDatabaseRefusedIt',
                ),
        },
      )
    } finally {
      setPending(false)
    }
  }

  if (alreadyRequested || sent) {
    return (
      <Button size={size} disabled>
        {t(
          'library.instruments.requestQualificationButton.qualificationRequested',
        )}
      </Button>
    )
  }

  return (
    <Button size={size} disabled={pending} onClick={() => void request()}>
      {pending
        ? t('library.instruments.requestQualificationButton.requesting')
        : t(
            'library.instruments.requestQualificationButton.requestQualification',
          )}
    </Button>
  )
}
