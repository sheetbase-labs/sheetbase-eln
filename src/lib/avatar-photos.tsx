import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { fetchMemberPhotos, memberPhotosQueryKey } from './avatar-photos-data'

import { AvatarPhotosContext } from './avatar-photos-context'

export { avatarPhotoUrl, useAvatarPhotoUrl } from './avatar-photos-context'

export function AvatarPhotosProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const query = useQuery({
    queryKey: memberPhotosQueryKey,
    queryFn: fetchMemberPhotos,
    staleTime: 5 * 60_000,
  })

  const photos = useMemo(
    () => query.data ?? new Map<string, string>(),
    [query.data],
  )

  return (
    <AvatarPhotosContext.Provider value={photos}>
      {children}
    </AvatarPhotosContext.Provider>
  )
}
