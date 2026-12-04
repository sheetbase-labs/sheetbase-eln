import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { createDataClient } from '#/lib/data-client'

import { AvatarPhotosContext } from './avatar-photos-context'

export { avatarPhotoUrl, useAvatarPhotoUrl } from './avatar-photos-context'

export const memberPhotosQueryKey = ['member-photos'] as const

const client = createDataClient()

export async function fetchMemberPhotos(): Promise<Map<string, string>> {
  const rows = await client.list<{ user_id: string; photo_version: string }>(
    'rpc/workspace_member_photos',
  )

  return new Map(rows.map((row) => [row.user_id, row.photo_version]))
}

export async function uploadMyPhoto(photo: Blob): Promise<void> {
  const response = await fetch('/api/avatars/me', {
    method: 'PUT',
    headers: { 'content-type': photo.type || 'application/octet-stream' },
    body: photo,
  })

  if (!response.ok) throw new Error(await errorMessage(response))
}

export async function removeMyPhoto(): Promise<void> {
  const response = await fetch('/api/avatars/me', { method: 'DELETE' })

  if (!response.ok) throw new Error(await errorMessage(response))
}

const apiError = z.object({
  error: z.object({ message: z.string().optional() }).optional(),
})

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = apiError.safeParse(await response.json())

    if (body.success && body.data.error?.message) return body.data.error.message
  } catch {
    // Fall through to the status text.
  }

  return response.statusText || `Request failed (${response.status})`
}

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
