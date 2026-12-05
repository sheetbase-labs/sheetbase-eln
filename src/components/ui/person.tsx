import { Avatar } from '#/components/ui/avatar'
import type { AvatarSize } from '#/components/ui/avatar'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

export function Person({
  userId,
  name,
  size = 'xs',
  you = false,
  className,
  children,
}: {
  userId?: string | null

  name: string

  you?: boolean
  size?: AvatarSize
  className?: string

  children?: React.ReactNode
}) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <Avatar userId={userId} name={name} size={size} aria-hidden />
      <span className="min-w-0 truncate">
        {you ? t('common.people.you') : name}
      </span>
      {children}
    </span>
  )
}
