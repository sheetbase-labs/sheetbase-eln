export type ShortcutScope = 'global' | 'panes' | 'list' | 'notebook' | 'review'

export type Platform = 'mac' | 'other'

export interface ShortcutDefinition {
  id: string
  scope: ShortcutScope

  keys: string[]
  description: string

  allowInInput?: boolean

  additional?: boolean

  when?: (event: KeyboardEvent) => boolean

  handler?: (event: KeyboardEvent) => void
}

interface ParsedBinding {
  key: string
  meta: boolean
  ctrl: boolean
  alt: boolean
  shift: boolean
}

const KEY_ALIASES = new Map([
  ['space', ' '],
  ['spacebar', ' '],
  ['esc', 'escape'],
  ['up', 'arrowup'],
  ['down', 'arrowdown'],
  ['left', 'arrowleft'],
  ['right', 'arrowright'],
])

const SHIFTED_KEYS = new Map([['\\', '|']])

const KEY_LABELS = new Map([
  [' ', 'Space'],
  ['escape', 'Esc'],
  ['enter', '↵'],
  ['tab', 'Tab'],
  ['arrowup', '↑'],
  ['arrowdown', '↓'],
  ['arrowleft', '←'],
  ['arrowright', '→'],
  ['backspace', '⌫'],
  ['delete', 'Del'],
])

export function currentPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other'

  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
    ? 'mac'
    : 'other'
}

export function parseBinding(
  binding: string,
  platform: Platform,
): ParsedBinding {
  const parts = binding.split('+')
  const rawKey = parts.pop() ?? ''
  const key = KEY_ALIASES.get(rawKey.toLowerCase()) ?? rawKey

  const parsed: ParsedBinding = {
    key,
    meta: false,
    ctrl: false,
    alt: false,
    shift: false,
  }

  for (const part of parts) {
    const token = part.toLowerCase()

    if (token === 'mod') {
      if (platform === 'mac') parsed.meta = true
      else parsed.ctrl = true
    } else if (token === 'meta' || token === 'cmd') parsed.meta = true
    else if (token === 'ctrl') parsed.ctrl = true
    else if (token === 'alt' || token === 'option') parsed.alt = true
    else if (token === 'shift') parsed.shift = true
  }

  return parsed
}

export function bindingMatches(
  event: KeyboardEvent,
  binding: string,
  platform: Platform,
): boolean {
  const parsed = parseBinding(binding, platform)

  const hasModifiers = parsed.meta || parsed.ctrl || parsed.alt || parsed.shift
  const shiftMatches = hasModifiers ? event.shiftKey === parsed.shift : true

  const keyMatches =
    event.key.toLowerCase() === parsed.key.toLowerCase() ||
    (parsed.shift && SHIFTED_KEYS.get(parsed.key) === event.key)

  return (
    keyMatches &&
    event.metaKey === parsed.meta &&
    event.ctrlKey === parsed.ctrl &&
    event.altKey === parsed.alt &&
    shiftMatches
  )
}

export function sequenceSteps(sequence: string): string[] {
  return sequence.trim().split(/\s+/).filter(Boolean)
}

export function stepMatches(
  event: KeyboardEvent,
  step: string,
  platform: Platform,
): boolean {
  return bindingMatches(event, step, platform)
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false

  if (
    target.isContentEditable ||
    target.closest('[contenteditable="true"], [contenteditable=""]')
  )
    return true
  const tag = target.tagName.toLowerCase()

  if (tag === 'textarea' || tag === 'select') return true

  if (target instanceof HTMLInputElement) {
    const type = target.type

    return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(type)
  }

  return false
}

/**
 * Whether this key press belongs to the control the keyboard is on: Enter and
 * Space press a button, and Enter follows a link. A page shortcut on the same
 * key steps aside. A control that was only clicked does not count, so after a
 * click on a tab, Enter still opens the row that is picked.
 */
export function pressesFocusedControl(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
    return false

  if (!(event.target instanceof HTMLElement)) return false

  const controls =
    event.key === 'Enter'
      ? 'button, summary, a[href], [role="button"], [role="tab"]'
      : event.key === ' '
        ? 'button, summary, [role="button"], [role="tab"]'
        : null

  return (
    controls !== null &&
    event.target.matches(controls) &&
    event.target.matches(':focus-visible')
  )
}

export function formatShortcut(binding: string, platform: Platform): string {
  const steps = sequenceSteps(binding)

  if (steps.length > 1) {
    return steps.map((step) => formatShortcut(step, platform)).join(' then ')
  }

  const parsed = parseBinding(binding, platform)
  const parts: string[] = []

  if (parsed.meta) parts.push('⌘')

  if (parsed.ctrl) parts.push('Ctrl')

  if (parsed.alt) parts.push(platform === 'mac' ? '⌥' : 'Alt')

  if (parsed.shift) parts.push(platform === 'mac' ? '⇧' : 'Shift')
  const label = KEY_LABELS.get(parsed.key)
  const key = label ?? (parsed.key === '\\' ? '\\' : parsed.key.toUpperCase())
  parts.push(key)

  return platform === 'mac' ? parts.join('') : parts.join('+')
}

export function appliesIn(
  definition: Pick<ShortcutDefinition, 'scope'>,
  scope: ShortcutScope,
): boolean {
  return (
    definition.scope === scope ||
    definition.scope === 'global' ||
    definition.scope === 'panes'
  )
}

export interface ShortcutRegistry {
  definitions: ShortcutDefinition[]

  inScope: (scope: ShortcutScope) => ShortcutDefinition[]

  match: (
    event: KeyboardEvent,
    scope: ShortcutScope,
    platform: Platform,
  ) => ShortcutDefinition | undefined
}

export function createShortcutRegistry(
  definitions: ShortcutDefinition[],
): ShortcutRegistry {
  const seen = new Set<string>()

  for (const definition of definitions) {
    if (seen.has(definition.id))
      throw new Error(`Duplicate shortcut id: ${definition.id}`)
    seen.add(definition.id)
  }

  return {
    definitions,
    inScope: (scope) => definitions.filter((d) => d.scope === scope),
    match: (event, scope, platform) =>
      definitions.find(
        (definition) =>
          appliesIn(definition, scope) &&
          definition.keys.some(
            (binding) =>
              !binding.includes(' ') &&
              bindingMatches(event, binding, platform),
          ),
      ),
  }
}
