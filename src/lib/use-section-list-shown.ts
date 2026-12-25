import { useChildMatches } from '@tanstack/react-router'

/**
 * Whether a section shows its list, rather than one of the records under it.
 *
 * Reads the page that is drawn, not the address: the address changes the
 * moment a row is opened, and going by it blanked the screen until the record
 * was ready.
 */
export function useSectionListShown(): boolean {
  return useChildMatches({ select: (matches) => matches.length === 0 })
}
