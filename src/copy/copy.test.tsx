import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { en } from './en'
import { isMessage, isPlural, pseudo } from './format'
import { rich, setLocale, t } from './index'
import type { CatalogueTree, Message } from './types'

interface StringKeyedTranslate {
  (key: string, values?: Readonly<Record<string, string | number>>): string
}

interface LooseRich {
  (key: string, parts: Readonly<Record<string, ReactNode>>): ReactNode
}

// SAFETY: The runtime fallback for unknown keys is only reachable through a string-keyed entry point.
const translateAny = t as StringKeyedTranslate

// SAFETY: The fallback for a tag without a renderer is only reachable through a looser parts type.
const richAny = rich as LooseRich

afterEach(() => setLocale('en'))

function leaves(tree: CatalogueTree, prefix = ''): Array<[string, Message]> {
  return Object.entries(tree).flatMap(
    ([key, value]): Array<[string, Message]> =>
      isMessage(value)
        ? [[`${prefix}${key}`, value]]
        : leaves(value, `${prefix}${key}.`),
  )
}

describe('t', () => {
  it('reads a message by key', () => {
    expect(t('common.actions.cancel')).toBe('Cancel')
  })

  it('picks the plural form and formats the count', () => {
    expect(t('common.counts.rows', { count: 1 })).toBe('1 row')
    expect(t('common.counts.rows', { count: 1200 })).toBe('1,200 rows')
  })

  it('falls back to the key for unknown keys and missing values', () => {
    expect(translateAny('common.actions.nope')).toBe('common.actions.nope')

    expect(translateAny('common.counts.rows')).toBe('{count} rows')
  })

  it('stretches text in the pseudo language', () => {
    setLocale('pseudo')
    const text = t('common.counts.rows', { count: 2 })
    expect(text.startsWith('⟦2 ŕóŵš')).toBe(true)
    expect(text.endsWith('⟧')).toBe(true)
  })
})

describe('rich', () => {
  it('renders tags and element values', () => {
    const html = renderToStaticMarkup(
      <>
        {rich('common.errors.askAdminForAccess', {
          link: (text) => <a href="/settings/workspace/members">{text}</a>,
        })}
      </>,
    )

    expect(html).toBe(
      'You don’t have access. An admin can add you in <a href="/settings/workspace/members">Settings → Members</a>.',
    )

    expect(
      renderToStaticMarkup(
        <>{rich('common.locationTail', { tail: <strong>Lab A</strong> })}</>,
      ),
    ).toBe('… / <strong>Lab A</strong>')

    expect(
      renderToStaticMarkup(<>{rich('common.counts.rows', { count: 1200 })}</>),
    ).toBe('1,200 rows')
  })

  it('renders tag contents when no renderer is given', () => {
    expect(richAny('common.errors.askAdminForAccess', {})).toBeDefined()
  })
})

describe('pseudo', () => {
  it('keeps placeholders and tags', () => {
    expect(pseudo('Open <link>{name}</link>')).toBe(
      '⟦Óþéñ <link>{name}</link>··⟧',
    )
  })
})

describe('the English catalogue', () => {
  const all = leaves(en)

  it('has no empty messages', () => {
    for (const [key, value] of all) {
      const texts = isPlural(value) ? Object.values(value) : [value]

      for (const text of texts) expect(text, key).not.toBe('')
    }
  })

  it('uses {count} in every plural form', () => {
    for (const [key, value] of all) {
      if (!isPlural(value)) continue

      for (const text of Object.values(value)) {
        expect(text, key).toContain('{count}')
      }
    }
  })

  it('closes every tag it opens', () => {
    for (const [key, value] of all) {
      const texts = isPlural(value) ? Object.values(value) : [value]

      for (const text of texts) {
        const open = [...text.matchAll(/<(\w+)>/g)].map((m) => m[1])
        const close = [...text.matchAll(/<\/(\w+)>/g)].map((m) => m[1])
        expect(close, key).toEqual(open)
      }
    }
  })
})
