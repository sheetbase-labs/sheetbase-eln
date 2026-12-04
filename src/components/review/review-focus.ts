export function focusChange(target: HTMLElement | undefined) {
  if (!target) return
  target.focus()

  const scrollIntoView = target.scrollIntoView

  if (typeof scrollIntoView === 'function') {
    scrollIntoView.call(target, { behavior: 'auto', block: 'nearest' })
  }
}
