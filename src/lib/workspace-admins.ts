import { createServerFn } from '@tanstack/react-start'

export interface WorkspaceAdminContact {
  name: string
  email: string
  role: string
}

export const getWorkspaceAdmins = createServerFn({ method: 'GET' }).handler(
  async (): Promise<WorkspaceAdminContact[]> => {
    const [{ getRequestHeaders }, { getCurrentContext, listAccessContacts }] =
      await Promise.all([
        import('@tanstack/react-start/server'),
        import('#/lib/current-user'),
      ])

    const context = await getCurrentContext(getRequestHeaders())

    if (!context?.workspace || context.workspace.suspended) return []

    return listAccessContacts(context.workspace.id)
  },
)

export const workspaceAdminsKey = (workspaceId: string) =>
  ['workspace-admins', workspaceId] as const

export function formatAdminNames(
  admins: readonly { name: string }[],
): string | null {
  const names = admins.map((a) => a.name)

  if (names.length === 0) return null

  if (names.length === 1) return names[0]

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
