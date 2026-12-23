import { Icon } from '#/components/icons'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'

export function CommentButton({
  count = 0,
  label = 'Comments',
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'children' | 'aria-label'> & {
  count?: number

  label?: string
}) {
  return (
    <Button
      type="button"
      variant="quiet"
      size="icon"
      aria-label={label}
      className={cn('relative', className)}
      {...props}
    >
      <Icon name="comment" className="size-3.5" aria-hidden="true" />
      {count > 0 ? (
        <Badge
          className="absolute -right-1.5 -top-1.5 h-3.5 min-w-3.5 px-0.5 leading-none"
          aria-hidden="true"
        >
          <span className="text-micro leading-none">
            {count > 9 ? '9+' : count}
          </span>
        </Badge>
      ) : null}
    </Button>
  )
}
