import { describe, expect, it } from 'vitest'

import {
  joinProsePayloads,
  proseBackspaceAction,
  proseRunMembers,
} from './notebook-prose-runs'
import type { RichTextPayload } from './blocks/rich-text-data'
import type { JsonObject } from './workspace-admin'

const paragraph = (text: string) => ({
  type: 'paragraph' as const,
  content: text ? [{ type: 'text' as const, text }] : [],
})

const payload = (...texts: string[]) => ({
  doc: { type: 'doc' as const, content: texts.map(paragraph) },
})

const prose = (...texts: string[]): RichTextPayload => payload(...texts)

const jsonProse = (...texts: string[]): JsonObject => payload(...texts)

const block = (id: string, type: string) => ({ id, type })

describe('proseRunMembers', () => {
  it('treats consecutive prose rows as one run', () => {
    const members = proseRunMembers([
      block('a', 'rich_text'),
      block('b', 'rich_text'),
      block('c', 'rich_text'),
    ])

    expect(members.a).toEqual({
      size: 3,
      indexInRun: 0,
      isFirst: true,
      isLast: false,
    })
    expect(members.b).toEqual({
      size: 3,
      indexInRun: 1,
      isFirst: false,
      isLast: false,
    })
    expect(members.c).toEqual({
      size: 3,
      indexInRun: 2,
      isFirst: false,
      isLast: true,
    })
  })

  it('leaves a lone prose row framed, because there is no seam to hide', () => {
    const members = proseRunMembers([
      block('a', 'rich_text'),
      block('b', 'sheet'),
      block('c', 'rich_text'),
    ])

    expect(members).toEqual({})
  })

  it('splits runs around a block of another kind', () => {
    const members = proseRunMembers([
      block('a', 'rich_text'),
      block('b', 'rich_text'),
      block('c', 'chart'),
      block('d', 'rich_text'),
      block('e', 'rich_text'),
    ])

    expect(members.a?.size).toBe(2)
    expect(members.b?.isLast).toBe(true)
    expect(members.d?.indexInRun).toBe(0)
    expect(members.e?.isLast).toBe(true)
    expect(members.c).toBeUndefined()
  })

  it('handles a run that reaches the end of the notebook', () => {
    const members = proseRunMembers([
      block('x', 'plate_map'),
      block('a', 'rich_text'),
      block('b', 'rich_text'),
    ])

    expect(members.b?.isLast).toBe(true)
    expect(members.x).toBeUndefined()
  })
})

describe('proseBackspaceAction', () => {
  it('joins when the rows can be joined', () => {
    expect(
      proseBackspaceAction({ currentIsEmpty: false, joined: prose('Merged.') }),
    ).toBe('join')
  })

  it('deletes an empty row, which is what the key did before joins existed', () => {
    expect(proseBackspaceAction({ currentIsEmpty: true, joined: null })).toBe(
      'delete-row',
    )
  })

  it('does nothing to a row with content that has nothing to join into', () => {
    expect(proseBackspaceAction({ currentIsEmpty: false, joined: null })).toBe(
      'none',
    )
  })
})

describe('joinProsePayloads', () => {
  it('appends the row below to the row above, in order', () => {
    expect(
      joinProsePayloads(jsonProse('First.'), jsonProse('Second.', 'Third.')),
    ).toEqual(prose('First.', 'Second.', 'Third.'))
  })

  it('drops the caret’s own empty paragraph, so no blank line is left behind', () => {
    expect(
      joinProsePayloads(jsonProse('Above.'), jsonProse('', 'Below.')),
    ).toEqual(prose('Above.', 'Below.'))
  })

  it('returns null when the row below brings nothing with it', () => {
    expect(joinProsePayloads(jsonProse('Above.'), jsonProse(''))).toBeNull()
  })

  it('returns null when either payload is not valid prose', () => {
    expect(joinProsePayloads(jsonProse('a'), { items: [] })).toBeNull()
    expect(joinProsePayloads({ items: [] }, jsonProse('a'))).toBeNull()
    expect(
      joinProsePayloads(jsonProse('a'), { doc: { type: 'doc', content: [] } }),
    ).toBeNull()
  })

  it('does not mutate either input', () => {
    const above = jsonProse('One.')
    const below = jsonProse('Two.')
    joinProsePayloads(above, below)
    expect(above).toEqual(jsonProse('One.'))
    expect(below).toEqual(jsonProse('Two.'))
  })
})
