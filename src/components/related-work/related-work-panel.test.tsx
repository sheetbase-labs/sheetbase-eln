import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render as plainRender, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { relatedWorkQueryKeys } from '#/lib/related-work'
import type { RelatedWorkItem } from '#/lib/related-work'
import { RelatedWorkList, RelatedWorkPanel } from './related-work-panel'

async function render(ui: ReactElement, data?: RelatedWorkItem[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  if (data) {
    client.setQueryData(relatedWorkQueryKeys.related('record', 'rec-1'), data)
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

  return plainRender(<RouterProvider router={router} />)
}

afterEach(cleanup)

const items: RelatedWorkItem[] = [
  {
    kind: 'record',
    id: 'rec-2',
    recordKind: 'experiment',
    label: 'Second run',
    identifier: 'EXP-2',
    reason: 'Linked to EXP-2',
    destination: '/records/rec-2',
  },
  {
    kind: 'dataset',
    id: 'ds-1',
    recordKind: null,
    label: 'Assay data',
    identifier: null,
    reason: 'Derived from dataset Assay data',
    destination: '/datasets/ds-1',
  },
]

describe('RelatedWorkList', () => {
  it('renders kind labels, titles, reasons and destination links', async () => {
    await render(<RelatedWorkList items={items} />)
    expect(screen.getByText('Second run')).toBeTruthy()
    expect(screen.getByText(/Linked to EXP-2/)).toBeTruthy()
    expect(screen.getByText(/Derived from dataset Assay data/)).toBeTruthy()
    const recordLink = screen.getByRole('link', { name: /Second run/ })
    expect(recordLink.getAttribute('href')).toBe('/records/rec-2')
    const datasetLink = screen.getByRole('link', { name: /Assay data/ })
    expect(datasetLink.getAttribute('href')).toBe('/datasets/ds-1')
  })
})

describe('RelatedWorkPanel', () => {
  it('shows a loading hint while fetching', async () => {
    await render(<RelatedWorkPanel kind="record" id="rec-1" />)
    expect(screen.getByText(/Loading related work/)).toBeTruthy()
  })

  it('stays silent when there is nothing related', async () => {
    const { container } = await render(
      <RelatedWorkPanel kind="record" id="rec-1" />,
      [],
    )

    expect(container.textContent).toBe('')
  })

  it('renders the section once items resolve', async () => {
    await render(<RelatedWorkPanel kind="record" id="rec-1" />, items)
    expect(screen.getByText('Related work')).toBeTruthy()
    expect(screen.getByText('Second run')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Assay data/ }).getAttribute('href'),
    ).toBe('/datasets/ds-1')
  })
})
