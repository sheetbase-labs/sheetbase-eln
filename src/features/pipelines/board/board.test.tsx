import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import {
  BoardButton,
  BoardRail,
  BoardRailItem,
  BoardScope,
  BoardSegmented,
  BoardStatus,
} from './board'

describe('board components', () => {
  it('draw the board markup: parts, status and switch', () => {
    const html = renderToStaticMarkup(
      <BoardScope>
        <BoardRail label="Steps">
          <BoardRailItem
            icon="table"
            kind="Calculate"
            summary="Step yield per run"
            count="96"
            state={<BoardStatus tone="ok">Passed</BoardStatus>}
            selected
            bad
            label="Step 1"
            onSelect={() => undefined}
          />
        </BoardRail>
        <BoardSegmented
          label="Edit as"
          options={[
            { value: 'form', label: 'Form' },
            { value: 'sql', label: 'SQL' },
          ]}
          value="form"
          onChange={() => undefined}
        />
        <BoardButton variant="primary" size="sm">
          Go
        </BoardButton>
      </BoardScope>,
    )

    expect(html).toContain('aria-current="step"')
    expect(html).toContain('class="bad"')
    expect(html).toContain('data-slot="status"')
    expect(html).toContain('text-success')
    expect(html).toContain('data-tabs="segment"')
    expect(html).toMatch(/data-size="sm" data-variant="primary"/)
  })
})
