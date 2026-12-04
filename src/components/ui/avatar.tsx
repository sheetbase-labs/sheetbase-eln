import { useEffect, useState } from 'react'

import { useAvatarPhotoUrl } from '#/lib/avatar-photos-context'
import { cn } from '#/lib/utils'

import { initialsFromName } from './initials'

const tones = {
  accent: 'bg-selection',
  review: 'bg-review-wash',
  ok: 'bg-success-wash',
  warn: 'bg-warning-wash',
} as const

export type AvatarTone = keyof typeof tones

const sizes = {
  xs: 'size-5 text-[0.6rem]',
  sm: 'size-[22px] text-[10px]',
  md: 'size-7 text-[11px]',
  lg: 'size-14 text-[18px]',
} as const

export type AvatarSize = keyof typeof sizes

export interface AvatarPerson {
  id?: string
  name: string

  initials?: string

  userId?: string | null
  tone?: AvatarTone
}

export function Avatar({
  initials,
  name,
  userId,
  src,
  tone = 'accent',
  size = 'md',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  initials?: string
  name?: string

  userId?: string | null

  src?: string
  tone?: AvatarTone
  size?: AvatarSize
}) {
  const stored = useAvatarPhotoUrl(userId)
  const photo = src ?? stored

  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => setFailed(null), [photo])
  const showPhoto = photo !== undefined && failed !== photo

  return (
    <span
      role={name ? 'img' : undefined}
      aria-label={name}
      title={name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-fg',
        sizes[size],
        tones[tone],
        className,
      )}
      {...props}
    >
      {showPhoto ? (
        <img
          src={photo}
          alt=""
          draggable={false}
          className="size-full rounded-full object-cover"
          onError={() => setFailed(photo)}
        />
      ) : (
        (initials ?? (name ? initialsFromName(name) : '?'))
      )}
    </span>
  )
}

export function AvatarStack({
  people,
  max = 4,
  size = 'sm',
  label,
  className,
}: {
  people: readonly AvatarPerson[]

  max?: number
  size?: AvatarSize
  label?: string
  className?: string
}) {
  const visible = people.slice(0, Math.max(0, max))
  const overflow = people.length - visible.length

  if (people.length === 0) return null

  return (
    <span
      role={label ? 'group' : undefined}
      aria-label={label}
      title={label}
      className={cn('inline-flex items-center -space-x-1.5', className)}
    >
      {visible.map((person) => (
        <Avatar
          key={person.id ?? person.name}
          name={person.name}
          initials={person.initials}
          userId={person.userId}
          tone={person.tone}
          size={size}
          className="ring-2 ring-surface"
        />
      ))}
      {overflow > 0 ? (
        <span
          aria-hidden="true"
          title={`${overflow} more`}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-full bg-surface-muted font-medium ring-2 ring-surface',
            sizes[size],
          )}
        >
          +{overflow}
        </span>
      ) : null}
    </span>
  )
}
