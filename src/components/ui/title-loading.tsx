import { Skeleton } from '#/components/ui/skeleton'

/**
 * Holds the place of a page title while its record loads, so the header never
 * names the wrong thing. Screen readers hear `label` instead of the bar.
 */
export function TitleLoading({ label }: { label: string }) {
  return (
    <span className="inline-flex max-w-full items-center align-middle">
      <Skeleton className="h-4 w-44 max-w-full" />
      <span className="sr-only">{label}</span>
    </span>
  )
}
