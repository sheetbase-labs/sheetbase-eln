import { t } from '#/copy'
import { useEffect, useState } from 'react'

import { Notice } from '#/components/ui/alert'
import { webSignOutRetentionStorage } from '#/lib/offline/retention'
import type { SignOutRetentionStorage } from '#/lib/offline/retention'

export function SignedOutSurface({
  retained,
  className,
}: {
  retained: number
  className?: string
}) {
  if (retained > 0) {
    return (
      <Notice icon="signOut" className={className}>
        {t('notebook.signedOutSurface.unsavedEditsOnThis')}
      </Notice>
    )
  }

  return (
    <Notice icon="signOut" className={className}>
      {t('notebook.signedOutSurface.youSignedOutOf')}
    </Notice>
  )
}

export function useRetainedDrafts(storage?: SignOutRetentionStorage): number {
  const [retained, setRetained] = useState(0)
  useEffect(() => {
    const source =
      storage ??
      (typeof window === 'undefined'
        ? null
        : webSignOutRetentionStorage(window.localStorage))

    setRetained(source?.read()?.retained ?? 0)
  }, [storage])

  return retained
}
