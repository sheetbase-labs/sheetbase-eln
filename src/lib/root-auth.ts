import { createServerFn } from '@tanstack/react-start'

import { capabilitiesFromEnv } from '#/lib/capabilities'
import { parseThemeCookie } from '#/lib/theme-cookie'

export const getAuthContextFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const headers = getRequestHeaders()

    const themePref = parseThemeCookie(headers.get('cookie')) ?? 'system'

    const [{ getCurrentContext }, { labLogoVersion }] = await Promise.all([
      import('#/lib/current-user'),
      import('#/lib/lab-logo.server'),
    ])

    const capabilities = capabilitiesFromEnv()
    const context = await getCurrentContext(headers)

    if (!context?.workspace)
      return {
        context,
        capabilities,
        counts: {},
        pinned: [],
        hiddenPages: [],
        notifications: [],
        themePref,
        labLogo: await labLogoVersion(null),
      }

    const [
      { getShellCounts },
      { getShellPinned, getShellNotifications, getShellHiddenPages },
    ] = await Promise.all([
      import('#/lib/shell-counts.server'),
      import('#/lib/shell-chrome.server'),
    ])

    const [counts, pinned, notifications, hiddenPages, labLogo] =
      await Promise.all([
        getShellCounts(context.workspace.id, context.user.id),
        getShellPinned(context.workspace.id, context.user.id),
        getShellNotifications(context.workspace.id, context.user.id),
        getShellHiddenPages(context.workspace.id),
        labLogoVersion(context.workspace.id),
      ])

    return {
      context,
      capabilities,
      counts,
      pinned,
      hiddenPages,
      notifications,
      themePref,
      labLogo,
    }
  },
)
