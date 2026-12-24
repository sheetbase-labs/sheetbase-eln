import { describe, expect, it } from 'vitest'

import { attachmentKey, checkAttachments, readAttachment } from './attachments'
import type { MoveAttachment } from './attachments'
import { fixKey } from './check'
import { MOVE_DATA_FILE_ROWS } from './kinds'

const attachment = (over: Partial<MoveAttachment>): MoveAttachment => ({
  id: 'a1',
  name: 'notebooks.eln',
  kind: 'notebooks',
  file: new File(['x'], 'notebooks.eln'),
  sha256: 'ABC123',
  rows: null,
  unreadable: null,
  ...over,
})

const context = {
  fixes: new Map(),
  alreadyIn: new Map(),
  projectId: 'p1',
}

describe('notebooks and data files', () => {
  it('makes each readable file one item in the move project', () => {
    const check = checkAttachments([attachment({})], context)

    expect(check.files).toEqual([
      {
        key: 'notebooks:file:notebooks.eln:abc123',
        fileId: 'a1',
        kind: 'notebooks',
        name: 'notebooks.eln',
        sha256: 'ABC123',
        project: { kind: 'existing', id: 'p1' },
      },
    ])
    expect(check.needYou).toBe(0)
  })

  it('skips a file that is already in, matched by name and content', () => {
    const a = attachment({})

    const check = checkAttachments([a], {
      ...context,
      alreadyIn: new Map([[attachmentKey(a), []]]),
    })

    expect(check.files).toEqual([])
    expect(check.alreadyIn).toBe(1)
  })

  it('flags a data file over the row limit and one that can’t be read', () => {
    const check = checkAttachments(
      [
        attachment({
          id: 'big',
          kind: 'datafiles',
          rows: MOVE_DATA_FILE_ROWS + 1,
        }),
        attachment({ id: 'bad', unreadable: 'Not a .eln archive.' }),
      ],
      context,
    )

    expect(check.problems.map((p) => [p.fileId, p.code])).toEqual([
      ['big', 'file-too-big'],
      ['bad', 'file-unreadable'],
    ])
    expect(check.needYou).toBe(2)
    expect(check.files).toEqual([])
  })

  it('leaves a file out when the person says so, and counts it', () => {
    const check = checkAttachments(
      [attachment({ id: 'big', kind: 'datafiles', rows: 5_000 })],
      {
        ...context,
        fixes: new Map([[fixKey('big', 'file-too-big'), 'leave-out-rows']]),
      },
    )

    expect(check.problems).toEqual([])
    expect(check.leftOut).toBe(1)
    expect(check.needYou).toBe(0)
  })

  it('reads a data file’s rows and refuses a notebook that isn’t a zip', async () => {
    const csv = await readAttachment(
      new File(['a,b\n1,2\n3,4\n'], 'results.csv'),
      'datafiles',
    )

    expect(csv.rows).toBe(2)
    expect(csv.sha256).toMatch(/^[0-9a-f]{64}$/)

    const notebook = await readAttachment(
      new File(['not a zip'], 'x.eln'),
      'notebooks',
    )

    expect(notebook.unreadable).toBeTruthy()
  })
})
