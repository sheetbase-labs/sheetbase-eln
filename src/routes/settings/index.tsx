import { createFileRoute, redirect } from '@tanstack/react-router'

import { settingsHomePath } from '#/components/settings/settings-nav'
import { settingsAccessOf } from '#/lib/settings-access'

export const Route = createFileRoute('/settings/')({
  beforeLoad: ({ context }) => {
    const { workspace } = context.context
    throw redirect({
      to: settingsHomePath(workspace?.role, settingsAccessOf(workspace)),
    })
  },
})
