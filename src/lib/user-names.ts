import { useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { useCallback, useMemo } from 'react'

import { unknownPersonLabel } from './unknown-person'

const resolveUserNamesFn = createServerFn({ method: 'POST' })
  .validator((userIds: string[]) => userIds)
  .handler(async ({ data }) => {
    const { resolveUserNames } = await import('#/lib/current-user')

    return resolveUserNames(data)
  })

export function useUserNames(
  userIds: string[],
  currentUser?: { id: string; name: string },
  resolve: (userIds: string[]) => Promise<Record<string, string>> = (ids) =>
    resolveUserNamesFn({ data: ids }),
) {
  const uniqueIds = useMemo(() => {
    const ids = new Set<string>()

    for (const id of userIds) if (id) ids.add(id)

    return Array.from(ids)
  }, [userIds])

  const query = useQuery({
    queryKey: ['user-names', uniqueIds],
    queryFn: () => resolve(uniqueIds),
    enabled: uniqueIds.length > 0,
  })

  const names = useMemo(() => {
    const map: Record<string, string> = {}

    if (currentUser) map[currentUser.id] = currentUser.name
    Object.assign(map, query.data ?? {})

    return map
  }, [currentUser, query.data])

  const userLabel = useCallback(
    (userId: string): string => names[userId] ?? unknownPersonLabel(userId),
    [names],
  )

  // While the names are on their way, a screen can wait instead of showing IDs.
  const loading = query.isLoading

  return useMemo(
    () => ({ names, userLabel, loading }),
    [names, userLabel, loading],
  )
}
