const FOCUS_WAIT_MS = 3000

type Insert = (text: string) => void

const insertIntoFocused: Insert = (text) => {
  document.execCommand('insertText', false, text)
}

function isCursorIn(target: HTMLElement | null): boolean {
  const active = document.activeElement

  return (
    target !== null &&
    active instanceof HTMLElement &&
    target.contains(active) &&
    active.isContentEditable
  )
}

export interface TypeAheadHold {
  release: (findTarget: (() => HTMLElement | null) | null) => Promise<void>
}

export function holdTypeAhead(
  root: HTMLElement,
  insert: Insert = insertIntoFocused,
): TypeAheadHold {
  let held = ''
  let clickedAway = false

  const onPointerDown = () => {
    clickedAway = true
  }

  const onBeforeInput = (event: InputEvent) => {
    event.preventDefault()
    event.stopPropagation()

    if (event.inputType === 'insertText' && event.data) {
      held += event.data
    } else if (event.inputType === 'deleteContentBackward') {
      held = held.slice(0, -1)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target

    if (target instanceof HTMLElement && target.isContentEditable) return

    if (event.ctrlKey || event.metaKey || event.altKey) return

    if (event.key.length !== 1) return

    event.preventDefault()
    event.stopPropagation()

    held += event.key
  }

  root.addEventListener('beforeinput', onBeforeInput, true)
  root.addEventListener('keydown', onKeyDown, true)
  root.addEventListener('pointerdown', onPointerDown, true)

  return {
    release: async (findTarget) => {
      try {
        if (!findTarget) return

        const deadline = Date.now() + FOCUS_WAIT_MS

        // The new block takes the cursor a moment after it is saved. Until then
        // a first letter would still go into the old one, so keep holding even
        // when nothing has been typed yet.
        while (!isCursorIn(findTarget())) {
          if (Date.now() > deadline || (clickedAway && held === '')) return

          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve())
          })
        }

        if (held !== '') insert(held)
      } finally {
        root.removeEventListener('beforeinput', onBeforeInput, true)
        root.removeEventListener('keydown', onKeyDown, true)
        root.removeEventListener('pointerdown', onPointerDown, true)
      }
    },
  }
}
