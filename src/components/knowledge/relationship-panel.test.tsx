import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'
import type { NotebookLink } from '#/lib/notebook-data'
import { relationshipQueryKeys } from '#/lib/relationships'
import type {
  RelationshipEndpoint,
  RelationshipLinks,
  RelationshipRow,
} from '#/lib/relationships'
import {
  PinnedRelationshipPanel,
  RelationshipList,
  RelationshipPanel,
} from './relationship-panel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface PanelData {
  links: RelationshipLinks
  endpoints?: Map<string, RelationshipEndpoint>
  rules?: Array<{ linkType: string; label: string }>
}

async function show(ui: React.ReactNode, data?: PanelData) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  if (data) {
    client.setQueryData(relationshipQueryKeys.links('rec-1'), data.links)
    client.setQueryData(
      relationshipQueryKeys.endpoints(
        JSON.stringify([
          [
            ...new Set([
              ...data.links.outgoing.map((link) => link.targetRecordId ?? ''),
              ...data.links.incoming.map((link) => link.sourceRecordId),
            ]),
          ].filter((id) => id !== '' && id !== 'rec-1'),
          [],
        ]),
      ),
      data.endpoints ?? new Map(),
    )
  }

  if (data?.rules) {
    client.setQueryData(
      ['model-relationship-rules', 'experiment'],
      data.rules.map((rule, index) => ({
        id: `rule-${index}`,
        sourceModelKey: 'experiment',
        targetModelKey: 'sample',
        minLinks: 0,
        maxLinks: null,
        ...rule,
      })),
    )
  }

  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={client}>{ui}</QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return render(<RouterProvider router={router} />)
}

const outgoing: RelationshipRow[] = [
  {
    linkId: 'out-1',
    direction: 'outgoing',
    linkType: 'sample',
    label: 'uses',
    otherRecordId: 'rec-2',
    state: 'available',
    title: 'Cell line',
    identifier: 'SMP-2',
    destination: '/samples/rec-2',
    createdAt: '2026-08-03T00:00:00Z',
    createdByUserId: 'user-1',
    duplicateCount: 1,
  },
  {
    linkId: 'out-arch',
    direction: 'outgoing',
    linkType: 'general',
    label: 'related to',
    otherRecordId: 'rec-3',
    state: 'archived',
    title: 'Old run',
    identifier: 'EXP-3',
    destination: null,
    createdAt: '2026-08-03T00:00:00Z',
    createdByUserId: null,
    duplicateCount: 1,
  },
]

const incoming: RelationshipRow[] = [
  {
    linkId: 'in-1',
    direction: 'incoming',
    linkType: 'general',
    label: 'related to',
    otherRecordId: 'rec-hidden',
    state: 'permission-restricted',
    title: 'Restricted record',
    identifier: null,
    destination: null,
    createdAt: '2026-08-03T00:00:00Z',
    createdByUserId: null,
    duplicateCount: 1,
  },
]

const link = (
  id: string,
  sourceRecordId: string,
  targetRecordId: string | null,
  targetKind: string,
  targetIdentifier: string,
  linkType: string,
): NotebookLink => ({
  id,
  sourceRecordId,
  targetRecordId,
  targetKind,
  targetIdentifier,
  linkType,
  createdAt: '2026-08-03T00:00:00Z',
  createdByUserId: null,
})

const PANEL_LINKS: RelationshipLinks = {
  outgoing: [
    link('out-1', 'rec-1', 'rec-2', 'sample', 'SMP-2', 'sample'),
    link('out-arch', 'rec-1', 'rec-3', 'experiment', 'EXP-3', 'general'),
  ],
  incoming: [
    link('in-1', 'rec-hidden', 'rec-1', 'experiment', 'EXP-9', 'general'),
  ],
}

const ENDPOINTS = new Map<string, RelationshipEndpoint>([
  [
    'rec-2',
    {
      id: 'rec-2',
      kind: 'sample',
      identifier: 'SMP-2',
      title: 'Cell line',
      archivedAt: null,
      deletedAt: null,
    },
  ],
  [
    'rec-3',
    {
      id: 'rec-3',
      kind: 'experiment',
      identifier: 'EXP-3',
      title: 'Old run',
      archivedAt: '2026-08-04T00:00:00Z',
      deletedAt: null,
    },
  ],
])

describe('RelationshipList', () => {
  it('renders outgoing and incoming sections with counts', async () => {
    await show(<RelationshipList outgoing={outgoing} incoming={incoming} />)
    expect(screen.getByText('Outgoing (2)')).toBeTruthy()
    expect(screen.getByText('Incoming (1)')).toBeTruthy()
  })

  it('links available rows to their stable-ID destinations', async () => {
    await show(<RelationshipList outgoing={outgoing} incoming={[]} />)
    const anchor = screen.getByRole('link', { name: /Cell line/ })
    expect(anchor.getAttribute('href')).toBe('/samples/rec-2')
    expect(screen.getByText('SMP-2')).toBeTruthy()
    expect(screen.getByText('uses')).toBeTruthy()
  })

  it('renders restricted rows honestly with no link and no identifier', async () => {
    await show(<RelationshipList outgoing={[]} incoming={incoming} />)
    expect(screen.getByText('Restricted record')).toBeTruthy()
    expect(screen.getByText('Permission restricted')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('renders archived rows distinctly without navigation', async () => {
    await show(<RelationshipList outgoing={[outgoing[1]]} incoming={[]} />)
    expect(screen.getByText('Old run')).toBeTruthy()
    expect(screen.getByText('Archived')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('RelationshipPanel', () => {
  it('shows a loading hint while fetching', async () => {
    vi.spyOn(notebookDataClient, 'list').mockReturnValue(
      new Promise(() => undefined),
    )
    await show(<RelationshipPanel recordId="rec-1" />)
    expect(screen.getByText(/Loading relationships/)).toBeTruthy()
  })

  it('stays silent when there are no relationships', async () => {
    const { container } = await show(<RelationshipPanel recordId="rec-1" />, {
      links: { outgoing: [], incoming: [] },
    })

    expect(container.textContent).toBe('')
  })

  it('renders both sections once rows resolve', async () => {
    await show(<RelationshipPanel recordId="rec-1" />, {
      links: PANEL_LINKS,
      endpoints: ENDPOINTS,
    })

    expect(screen.getByText('Relationships')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Cell line/ }).getAttribute('href'),
    ).toBe('/samples/rec-2')
    expect(screen.getByText('Restricted record')).toBeTruthy()
  })

  it('feeds the source Model rules into the relationship labels', async () => {
    await show(
      <RelationshipPanel recordId="rec-1" sourceModelKey="experiment" />,
      {
        links: PANEL_LINKS,
        endpoints: ENDPOINTS,
        rules: [{ linkType: 'sample', label: 'consumes' }],
      },
    )

    expect(screen.getByText('consumes')).toBeTruthy()
  })
})

describe('PinnedRelationshipPanel', () => {
  it('renders the pinned snapshot without links or actions', async () => {
    await show(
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

  it('renders nothing when the snapshot has no links', async () => {
    const { container } = await show(<PinnedRelationshipPanel links={[]} />)

    expect(container.textContent).toBe('')
  })
})

describe('RelationshipList windowing and metadata', () => {
  function manyRows(n: number): RelationshipRow[] {
    return Array.from({ length: n }, (_, i) => ({
      linkId: `row-${i}`,
      direction: 'outgoing' as const,
      linkType: 'general',
      label: 'related to',
      otherRecordId: `rec-${i}`,
      state: 'available' as const,
      title: `Record ${i}`,
      identifier: `EXP-${i}`,
      destination: `/records/rec-${i}`,
      createdAt: '2026-08-03T00:00:00Z',
      createdByUserId: null,
      duplicateCount: 1,
    }))
  }

  it('windows heavy directions but keeps exact counts', async () => {
    await show(<RelationshipList outgoing={manyRows(30)} incoming={[]} />)
    expect(screen.getByText('Outgoing (30)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show all 30' })).toBeTruthy()
    expect(screen.getByText('Record 0')).toBeTruthy()
    expect(screen.getByText('Record 24')).toBeTruthy()
    expect(screen.queryByText('Record 25')).toBeNull()
  })

  it('expands to the full list on Show all', async () => {
    await show(<RelationshipList outgoing={manyRows(30)} incoming={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30' }))
    expect(screen.getByText('Record 29')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })

  it('shows a count badge for collapsed duplicate edges', async () => {
    await show(
      <RelationshipList
        outgoing={[{ ...outgoing[0], linkId: 'dup', duplicateCount: 3 }]}
        incoming={[]}
      />,
    )
    const badge = screen.getByText('×3')
    expect(badge.getAttribute('aria-label')).toBe('3 identical links')
  })

  it('exposes link creation metadata as hover detail', async () => {
    const { container } = await show(
      <RelationshipList outgoing={[outgoing[0]]} incoming={[]} />,
    )

    const item = container.querySelector('li[title]')
    expect(item?.getAttribute('title')).toContain('2026-08-03T00:00:00Z')
    expect(item?.getAttribute('title')).toContain('user-1')
  })
})
