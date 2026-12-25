const CONTROL =
  'button, input, select, textarea, summary, [role="button"], [role="combobox"], [contenteditable="true"]'

/**
 * Whether a key press in a list row belongs to a button, menu or field inside
 * the row, so the row leaves it alone. A menu opened from the row is drawn
 * outside it, and counts too.
 */
export function onRowControl(target: EventTarget | null, row: Element) {
  if (!(target instanceof Element) || target === row) return false

  if (!row.contains(target)) return true
  const control = target.closest(CONTROL)

  return control !== null && control !== row && row.contains(control)
}

/** The same for Enter, which also belongs to a link. */
export function enterStaysInside(target: EventTarget | null, row: Element) {
  return (
    onRowControl(target, row) ||
    (target instanceof Element && target.closest('a[href]') !== null)
  )
}
