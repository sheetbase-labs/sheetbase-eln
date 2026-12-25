import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { PinnedRelationshipPanel } from './relationship-panel'

afterEach(cleanup)

describe('PinnedRelationshipPanel', () => {
  it('renders the pinned snapshot without links or actions', () => {
    render(
      <PinnedRelationshipPanel
        links={[
          {
            id: 'pin-1',
            sourceRecordId: 'rec-1',
            targetRecordId: 'rec-2',
            targetKind: 'sample',
            targetIdentifier: 'SMP-2',
            linkType: 'sample',
            createdAt: '2026-08-03T00:00:00Z',
            createdByUserId: null,
          },
        ]}
      />,
    )

    expect(screen.getByText('Relationships')).toBeTruthy()
    expect(screen.getByText('SMP-2')).toBeTruthy()
    expect(screen.getByText('uses')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('renders nothing when the snapshot has no links', () => {
    const { container } = render(<PinnedRelationshipPanel links={[]} />)

    expect(container.textContent).toBe('')
  })
})
