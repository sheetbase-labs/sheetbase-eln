import type { ParsedLocation } from '@tanstack/react-router'

// The key the router saves scroll positions under.
const scrollKey = (location: ParsedLocation) =>
  location.state.__TSR_key ?? location.href

/**
 * Decides when the router may put scroll positions back. Reloading the page
 * that is already open also ends in "rendered", and the router would then put
 * every scroller back to where it was when the reload began, undoing what the
 * person scrolled meanwhile. Saves reload the page behind the scenes, so only
 * opening another page restores.
 */
export function createScrollMemory() {
  let renderedKey: string | undefined

  return {
    restores: ({ location }: { location: ParsedLocation }) =>
      scrollKey(location) !== renderedKey,
    rendered: ({ toLocation }: { toLocation: ParsedLocation }) => {
      renderedKey = scrollKey(toLocation)
    },
  }
}
