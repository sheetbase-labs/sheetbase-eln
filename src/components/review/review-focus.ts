interface ScrollableTarget {
  scrollIntoView?: (options: ScrollIntoViewOptions) => void
}

export function focusChange(target: HTMLElement | undefined) {
  if (!target) return
  target.focus()

  // SAFETY: jsdom and some embedded browsers omit scrollIntoView even though
  // the DOM type declares it.
  const scrollIntoView = (target as ScrollableTarget).scrollIntoView

  if (scrollIntoView) {
    scrollIntoView.call(target, { behavior: 'auto', block: 'nearest' })
  }
}
