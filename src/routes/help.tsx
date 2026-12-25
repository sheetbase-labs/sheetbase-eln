import type { ReactNode } from 'react'
import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'

import { Status } from '#/components/ui/status'
import { DescriptionList } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import { useHelp } from '#/lib/help'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/help')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: HelpLayout,
})

function HelpLayout() {
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto">
      <Outlet />
    </div>
  )
}

export function ReleaseCard() {
  const help = useHelp()
  const rows: Array<[string, ReactNode]> = []

  if (help) {
    // Preview and dev builds carry a deploy name, not a release number.
    if (/^v?\d/.test(help.release.version))
      rows.push([
        t('settings.help.layout.version'),
        <span className="mono">{help.release.version}</span>,
      ])

    if (help.release.validation.tone === 'ok')
      rows.push([
        t('settings.help.layout.status'),
        <Status tone="ok">{help.release.validation.label}</Status>,
      ])

    if (
      help.release.build !== help.release.version &&
      help.release.build !== 'untracked'
    )
      rows.push([
        t('settings.help.layout.build'),
        <span className="mono text-caption">{help.release.build}</span>,
      ])
  }

  // A card with a title and nothing under it says nothing.
  if (help && rows.length === 0) return null

  return (
    <Card
      render={<section />}
      tone="plain"
      aria-labelledby="release-h"
      className="flex flex-col gap-2"
    >
      <SectionHeading level="small" id="release-h">
        {t('settings.help.layout.release')}
      </SectionHeading>
      {help ? (
        <DescriptionList labelWidth={84} items={rows} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
      )}
    </Card>
  )
}
