import { BRAND_MARK_SPOKES } from '#/components/ui/brand-mark-spokes'
import { cn } from '#/lib/utils'

type SpokeStyle = React.CSSProperties & { '--i': number }

export function Spinner({
  label,
  size = 12,
  className,
  ...props
}: {
  label?: string

  size?: number
} & Omit<React.ComponentProps<'svg'>, 'name'>) {
  return (
    <svg
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      width={size}
      height={size}
      viewBox="0 0 2000 2000"
      fill="currentColor"
      data-slot="spinner"
      className={cn('brand-spinner shrink-0', className)}
      {...props}
    >
      {BRAND_MARK_SPOKES.map((d, i) => {
        const style: SpokeStyle = { '--i': i }

        return <path key={i} d={d} style={style} />
      })}
    </svg>
  )
}
