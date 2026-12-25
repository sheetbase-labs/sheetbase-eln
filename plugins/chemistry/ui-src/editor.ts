import {
  CleanIcon,
  Delete02Icon,
  EraserIcon,
  LassoTool01Icon,
  Undo02Icon,
  ZoomInAreaIcon,
} from '@hugeicons/core-free-icons'

import { OCL } from './common'
import './editor.css'

type IconParts = ReadonlyArray<
  readonly [string, Readonly<Record<string, string | number>>]
>

/** The library's own tool numbers: its two columns of seventeen buttons. */
const COLUMN = 17
const TOOL_SIZE = 21
const TOOL_MARGIN = 2
const STEREO_TOOL = 20

interface Tool {
  at: number
  label: string
  /** What the button shows: an icon, or a letter. */
  icon?: string
  text?: string
  /** Does its work at once instead of staying picked. */
  once?: boolean
}

function svg(inner: string): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
}

function appIcon(icon: IconParts): string {
  return svg(
    icon
      .map(([tag, attributes]) => {
        const written = Object.entries(attributes)
          .filter(([name]) => name === 'd' || /^(c|r)[xy]?$/.test(name))
          .map(([name, value]) => `${name}="${value}"`)
          .join(' ')

        return `<${tag} ${written} />`
      })
      .join(''),
  )
}

function ring(sides: number, aromatic = false): string {
  const points = Array.from({ length: sides }, (_, corner) => {
    const turn = (corner * 2 * Math.PI) / sides - Math.PI / 2
    const flat = sides % 2 === 0 && sides !== 6 ? Math.PI / sides : 0

    return `${(12 + 9.5 * Math.cos(turn + flat)).toFixed(1)},${(12 + 9.5 * Math.sin(turn + flat)).toFixed(1)}`
  }).join(' ')

  return svg(
    `<polygon points="${points}" />${aromatic ? '<circle cx="12" cy="12" r="4.5" />' : ''}`,
  )
}

const atom = (at: number, symbol: string, name: string): Tool => ({
  at,
  text: symbol,
  label: name,
})

const TOOLS: Tool[][] = [
  [
    { at: 2, label: 'Select', icon: appIcon(LassoTool01Icon) },
    { at: 4, label: 'Erase', icon: appIcon(EraserIcon) },
    { at: 18, label: 'Zoom and turn', icon: appIcon(ZoomInAreaIcon) },
  ],
  [
    { at: 5, label: 'Bond', icon: svg('<path d="M4 20 20 4" />') },
    { at: 22, label: 'Chain', icon: svg('<path d="m2 16 6.5-8 7 8L22 8" />') },
    {
      at: 6,
      label: 'Bond towards you',
      icon: svg('<path d="M4 20 17 4l3 3z" fill="currentColor" />'),
    },
    {
      at: 23,
      label: 'Bond away from you',
      icon: svg(
        '<path d="m5.5 17.5 1 1M8 14l2 2M10.500 10.500l3 3M13 7l4 4M15.500 3.500l5 5" />',
      ),
    },
  ],
  [
    { at: 26, label: 'Benzene ring', icon: ring(6, true) },
    { at: 25, label: 'Six-membered ring', icon: ring(6) },
    { at: 8, label: 'Five-membered ring', icon: ring(5) },
    { at: 7, label: 'Three-membered ring', icon: ring(3) },
    { at: 24, label: 'Four-membered ring', icon: ring(4) },
    { at: 9, label: 'Seven-membered ring', icon: ring(7) },
  ],
  [
    atom(11, 'C', 'Carbon'),
    atom(12, 'N', 'Nitrogen'),
    atom(13, 'O', 'Oxygen'),
    atom(30, 'S', 'Sulfur'),
    atom(29, 'P', 'Phosphorus'),
    atom(14, 'F', 'Fluorine'),
    atom(31, 'Cl', 'Chlorine'),
    atom(15, 'Br', 'Bromine'),
    atom(32, 'I', 'Iodine'),
    atom(16, 'H', 'Hydrogen'),
    atom(28, 'Si', 'Silicon'),
    atom(33, '…', 'Other atom'),
  ],
  [
    atom(10, '+', 'Positive charge'),
    atom(27, '−', 'Negative charge'),
    atom(3, '?', 'Unknown stereo centre'),
    atom(STEREO_TOOL, 'abs', 'Stereo group'),
  ],
  [
    { at: 17, label: 'Undo', icon: appIcon(Undo02Icon), once: true },
    { at: 1, label: 'Tidy up', icon: appIcon(CleanIcon), once: true },
    { at: 0, label: 'Clear', icon: appIcon(Delete02Icon), once: true },
  ],
]

/** Each click on the stereo tool moves it on, as the library does. */
const STEREO_GROUPS = ['abs', 'and', 'or'] as const

/**
 * The drawing editor with a toolbar in the app's look. The library draws its
 * own small toolbar on a canvas; that one stays, out of sight, and does the
 * work: a button here presses the matching one there, and the picked tool is
 * read back from it, so a keyboard shortcut shows here too.
 */
export function structureEditor(host: HTMLElement) {
  host.innerHTML =
    '<div class="editor-frame"><div class="editor-tools" role="toolbar" aria-label="Drawing tools"></div><div class="editor-canvas"></div></div>'
  const tools = host.querySelector<HTMLElement>('.editor-tools')!
  const area = host.querySelector<HTMLElement>('.editor-canvas')!
  const editor = new OCL.CanvasEditor(area, { initialMode: 'molecule' })
  const shadow = area.firstElementChild!.shadowRoot!
  const [libraryTools, drawing] = Array.from(shadow.querySelectorAll('canvas'))

  ;(area.firstElementChild as HTMLElement).style.background = 'transparent'
  Object.assign(libraryTools!.style, {
    position: 'absolute',
    opacity: '0',
    pointerEvents: 'none',
  })
  drawing!.setAttribute('aria-label', 'Structure drawing')
  drawing!.style.display = 'block'

  const look = document.createElement('style')
  // White turns into the dark surface and black into the light text, while
  // each atom keeps its hue.
  look.textContent =
    ':host-context([data-theme="dark"]) canvas{filter:invert(.9) hue-rotate(180deg)}' +
    'dialog{font:13px/1.45 system-ui,sans-serif;border:1px solid var(--sb-border);border-radius:8px;' +
    'padding:16px;background:var(--sb-surface);color:var(--sb-fg)}'
  shadow.append(look)

  const place = (at: number) => ({
    x: TOOL_MARGIN + TOOL_SIZE * (Math.floor(at / COLUMN) + 0.5),
    y: TOOL_MARGIN + TOOL_SIZE * ((at % COLUMN) + 0.5),
  })

  function press(at: number) {
    const { x, y } = place(at)

    for (const type of ['pointerdown', 'pointerup']) {
      // The library listens for the release on the document, past its shadow root.
      const event = new PointerEvent(type, {
        pointerId: 1,
        bubbles: true,
        composed: true,
      })

      // Said outright: on a sharp or zoomed screen the browser works these out
      // wrongly for an event made in code, and another tool would be picked.
      Object.defineProperties(event, {
        offsetX: { value: x },
        offsetY: { value: y },
      })
      libraryTools!.dispatchEvent(event)
    }
  }

  const buttons = new Map<number, HTMLButtonElement>()
  let stereo = 0

  for (const [index, group] of TOOLS.entries()) {
    const wrap = document.createElement('div')

    wrap.className = 'editor-group'

    for (const tool of group) {
      const button = document.createElement('button')

      button.type = 'button'
      button.title = tool.label
      button.setAttribute('aria-label', tool.label)

      if (tool.icon) button.innerHTML = tool.icon
      else button.textContent = tool.text ?? ''

      button.addEventListener('click', () => {
        const again = button.getAttribute('aria-pressed') === 'true'

        if (tool.at === STEREO_TOOL && again) {
          stereo = (stereo + 1) % STEREO_GROUPS.length
          button.textContent = STEREO_GROUPS[stereo]!
        }

        // The library ignores a second press of the tool already picked.
        press(tool.at)
        showPicked()
      })

      if (!tool.once) buttons.set(tool.at, button)
      wrap.append(button)
    }

    if (index === TOOLS.length - 1) {
      const spacer = document.createElement('span')

      spacer.className = 'editor-spacer'
      tools.append(spacer)
    }
    tools.append(wrap)
  }

  const pen = libraryTools!.getContext('2d', { willReadFrequently: true })!

  function picked(): number | undefined {
    const scale = libraryTools!.width / libraryTools!.clientWidth || 1

    return [...buttons.keys()].find((at) => {
      const { x, y } = place(at)
      const corner = pen.getImageData(
        Math.round((x - TOOL_SIZE / 2 + 1) * scale),
        Math.round((y - TOOL_SIZE / 2 + 1) * scale),
        1,
        1,
      ).data

      // The picked button is the one the library fills with grey.
      return corner[3] === 255 && corner[0] === corner[1] && corner[0]! < 250
    })
  }

  function showPicked() {
    // The library paints its toolbar on the next frame, and asked for it first.
    requestAnimationFrame(() => {
      const now = picked()

      for (const [at, button] of buttons)
        button.setAttribute('aria-pressed', String(at === now))
    })
  }

  drawing!.addEventListener('keyup', showPicked)
  showPicked()

  return editor
}
