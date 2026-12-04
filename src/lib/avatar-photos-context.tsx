import { createContext, useContext } from 'react'

export function avatarPhotoUrl(userId: string, version: string): string {
  return `/api/avatars/${encodeURIComponent(userId)}?v=${encodeURIComponent(version)}`
}

export const AvatarPhotosContext = createContext<ReadonlyMap<string, string>>(
  new Map(),
)

export function useAvatarPhotoUrl(
  userId: string | null | undefined,
): string | undefined {
  const photos = useContext(AvatarPhotosContext)

  if (!userId) return undefined
  const version = photos.get(userId)

  return version ? avatarPhotoUrl(userId, version) : undefined
}
