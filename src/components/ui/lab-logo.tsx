import { useRouter } from '@tanstack/react-router'

import { BrandMark } from '#/components/ui/brand-mark'
import { labLogoUrl } from '#/lib/lab-logo'
import { cn } from '#/lib/utils'

interface MountedRouter {
  state?: { matches: { context: { labLogo?: string | null } }[] }
}

export function useLabLogoVersion(): string | null {
  // SAFETY: `useRouter({ warn: false })` returns undefined when no router is

  const router = useRouter({ warn: false }) as MountedRouter | undefined

  return router?.state?.matches.at(0)?.context.labLogo ?? null
}

export function LabLogo({
  height = 26,
  className,
  fallback = 'mark',
}: {
  height?: number
  className?: string
  fallback?: 'mark' | 'none'
}) {
  const version = useLabLogoVersion()

  if (!version) {
    return fallback === 'mark' ? (
      <BrandMark size={height} className={className} />
    ) : null
  }

  return (
    <img
      src={labLogoUrl(version)}
      alt=""
      style={{ height }}
      className={cn('w-auto max-w-[180px] object-contain', className)}
    />
  )
}
