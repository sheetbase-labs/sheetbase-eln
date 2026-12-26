import { describe, expect, it } from 'vitest'

import {
  bindingMatches,
  createShortcutRegistry,
  formatShortcut,
  isEditableTarget,
  parseBinding,
  pressesFocusedControl,
  sequenceSteps,
} from './shortcuts'
import type { ShortcutDefinition } from './shortcuts'

function key(init: KeyboardEventInit) {
  return new KeyboardEvent('keydown', init)
}

describe('parseBinding', () => {
  it('maps mod to ⌘ on macOS and Ctrl elsewhere', () => {
    expect(parseBinding('mod+k', 'mac')).toMatchObject({ key: 'k', meta: true })
    expect(parseBinding('mod+k', 'other')).toMatchObject({
      key: 'k',
      ctrl: true,
    })
  })

  it('parses shift, alt and a bare key', () => {
    expect(parseBinding('shift+enter', 'mac')).toMatchObject({
      key: 'enter',
      shift: true,
    })
    expect(parseBinding('?', 'mac')).toMatchObject({ key: '?' })
  })

  it('aliases the design’s named keys to KeyboardEvent.key values', () => {
    expect(parseBinding('space', 'mac')).toMatchObject({ key: ' ' })
    expect(parseBinding('esc', 'mac')).toMatchObject({ key: 'escape' })
    expect(parseBinding('arrowup', 'mac')).toMatchObject({ key: 'arrowup' })
  })
})

describe('bindingMatches', () => {
  it('matches ⌘K on macOS', () => {
    expect(
      bindingMatches(key({ key: 'k', metaKey: true }), 'mod+k', 'mac'),
    ).toBe(true)
    expect(bindingMatches(key({ key: 'k' }), 'mod+k', 'mac')).toBe(false)
  })

  it('matches Ctrl+K on other platforms', () => {
    expect(
      bindingMatches(key({ key: 'k', ctrlKey: true }), 'mod+k', 'other'),
    ).toBe(true)
    expect(
      bindingMatches(key({ key: 'k', metaKey: true }), 'mod+k', 'other'),
    ).toBe(false)
  })

  it('matches a bare key with or without Shift', () => {
    expect(bindingMatches(key({ key: '?', shiftKey: true }), '?', 'mac')).toBe(
      true,
    )
    expect(bindingMatches(key({ key: 'c', shiftKey: true }), 'c', 'mac')).toBe(
      true,
    )

    expect(bindingMatches(key({ key: ' ' }), 'space', 'mac')).toBe(true)

    expect(
      bindingMatches(
        key({ key: 'Enter', metaKey: true, shiftKey: true }),
        'mod+enter',
        'mac',
      ),
    ).toBe(false)
  })
})

describe('sequenceSteps', () => {
  it('splits a sequence on spaces', () => {
    expect(sequenceSteps('g h')).toEqual(['g', 'h'])
    expect(sequenceSteps('  mod+k  ')).toEqual(['mod+k'])
  })
})

describe('isEditableTarget', () => {
  it('detects text inputs, textareas and contenteditable', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    expect(isEditableTarget(input)).toBe(true)
    expect(isEditableTarget(textarea)).toBe(true)
    expect(isEditableTarget(editable)).toBe(true)
  })

  it('does not treat a checkbox or a button as editable', () => {
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    expect(isEditableTarget(checkbox)).toBe(false)
    expect(isEditableTarget(document.createElement('button'))).toBe(false)
  })
})

describe('pressesFocusedControl', () => {
  function pressOn(tag: string, init: KeyboardEventInit) {
    const el = document.createElement(tag)

    if (el instanceof HTMLAnchorElement) el.href = '/samples'
    el.tabIndex = 0
    document.body.append(el)
    el.focus()
    // The test DOM guesses :focus-visible from earlier events, and now and then
    // says no for the element that has focus. A browser says yes after a key.
    const matches = el.matches.bind(el)

    Object.defineProperty(el, 'matches', {
      value: (selector: string) =>
        selector === ':focus-visible'
          ? document.activeElement === el
          : matches(selector),
    })

    const event = key(init)
    let answer = false
    el.addEventListener('keydown', () => {
      answer = pressesFocusedControl(event)
    })
    el.dispatchEvent(event)
    el.remove()

    return answer
  }

  it('leaves Enter and Space to a focused button', () => {
    expect(pressOn('button', { key: 'Enter' })).toBe(true)
    expect(pressOn('button', { key: ' ' })).toBe(true)
  })

  it('leaves Enter to a link, but Space still peeks at it', () => {
    expect(pressOn('a', { key: 'Enter' })).toBe(true)
    expect(pressOn('a', { key: ' ' })).toBe(false)
  })

  it('lets page shortcuts have every other key', () => {
    expect(pressOn('button', { key: 'j' })).toBe(false)
    expect(pressOn('button', { key: 'Enter', altKey: true })).toBe(false)
    expect(pressOn('div', { key: 'Enter' })).toBe(false)
  })
})

describe('formatShortcut', () => {
  it('uses glyphs on macOS and words elsewhere', () => {
    expect(formatShortcut('mod+k', 'mac')).toBe('⌘K')
    expect(formatShortcut('mod+k', 'other')).toBe('Ctrl+K')
    expect(formatShortcut('mod+shift+enter', 'mac')).toBe('⌘⇧↵')
  })

  it('spells the design’s named keys', () => {
    expect(formatShortcut('space', 'mac')).toBe('Space')
    expect(formatShortcut('escape', 'mac')).toBe('Esc')
    expect(formatShortcut('arrowup', 'mac')).toBe('↑')
    expect(formatShortcut('arrowdown', 'mac')).toBe('↓')
    expect(formatShortcut('tab', 'mac')).toBe('Tab')
  })

  it('reads a sequence as “G then H”', () => {
    expect(formatShortcut('g h', 'mac')).toBe('G then H')
  })
})

describe('createShortcutRegistry', () => {
  const definitions: ShortcutDefinition[] = [
    { id: 'palette', scope: 'global', keys: ['mod+k'], description: 'Search' },
    { id: 'home', scope: 'global', keys: ['g h'], description: 'Go home' },
    { id: 'next', scope: 'list', keys: ['j'], description: 'Next row' },
  ]

  it('rejects duplicate ids', () => {
    expect(() =>
      createShortcutRegistry([
        ...definitions,
        { id: 'palette', scope: 'global', keys: ['mod+p'], description: 'x' },
      ]),
    ).toThrow(/Duplicate shortcut id/)
  })

  it('lists definitions in a scope', () => {
    const registry = createShortcutRegistry(definitions)
    expect(registry.inScope('list').map((d) => d.id)).toEqual(['next'])
    expect(registry.inScope('notebook')).toEqual([])
  })

  it('matches single bindings in the active scope and global', () => {
    const registry = createShortcutRegistry(definitions)
    expect(
      registry.match(key({ key: 'k', metaKey: true }), 'list', 'mac')?.id,
    ).toBe('palette')
    expect(registry.match(key({ key: 'j' }), 'list', 'mac')?.id).toBe('next')
    expect(registry.match(key({ key: 'j' }), 'global', 'mac')).toBeUndefined()
  })

  it('does not match multi-step sequences as single bindings', () => {
    const registry = createShortcutRegistry(definitions)
    expect(registry.match(key({ key: 'g' }), 'global', 'mac')).toBeUndefined()
  })
})
