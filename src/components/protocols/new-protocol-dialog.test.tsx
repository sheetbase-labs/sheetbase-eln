import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'
import { NewProtocolDialog } from './new-protocol-dialog'

const PROJECT = '00000000-0000-4000-8000-0000000000a1'
const READ_ONLY = '00000000-0000-4000-8000-0000000000a2'

const list = vi.spyOn(notebookDataClient, 'list')
const rpc = vi.spyOn(notebookDataClient, 'rpc')

const perm = {
  can_edit: true,
  can_review: false,
  can_manage: false,
  can_view: true,
  client_portal: false,
}

afterEach(() => {
  cleanup()
  list.mockReset()
  rpc.mockReset()
})

function renderDialog() {
  const root = createRootRoute({ component: () => <NewProtocolDialog /> })

  const notebook = createRoute({
    getParentRoute: () => root,
    path: '/records/$recordId/notebook',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([notebook]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

describe('NewProtocolDialog', () => {
  it('creates a protocol_template in an editable project and opens its document', async () => {
    list.mockResolvedValue([
      {
        id: READ_ONLY,
        title: 'Aardvark (view only)',
        archived_at: null,
        status: 'active',
      },
      { id: PROJECT, title: 'Bravo', archived_at: null, status: 'active' },
    ])
    rpc.mockImplementation(async (name: string) => {
      if (name === 'my_project_permissions')
        return [
          { project_id: PROJECT, access_level: 'editor', ...perm },
          {
            project_id: READ_ONLY,
            access_level: 'viewer',
            ...perm,
            can_edit: false,
          },
        ]

      if (name === 'create_record_with_blocks')
        return {
          record: {
            id: 'rec-1',
            workspace_id: 'ws-1',
            project_id: PROJECT,
            folder_id: null,
            kind: 'protocol_template',
            identifier: 'PRT-1',
            title: 'Depth-filter clarification',
            status: 'draft',
            tags: [],
            structure_version: 1,
            metadata_version: 1,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
            archived_at: null,
            deleted_at: null,
            created_by_user_id: 'u-1',
            updated_by_user_id: null,
            properties: null,
            custom_fields: {},
            locked_at: null,
            locked_by_revision_id: null,
          },
          blocks: [],
        }

      return null
    })

    const router = renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'New protocol' }))
    const project = await screen.findByRole('button', { name: /^Project/ })
    await waitFor(() => expect(project.textContent).toContain('Bravo'))
    fireEvent.click(project)
    const dialogs = await screen.findAllByRole('dialog')
    const picker = dialogs[dialogs.length - 1]
    await within(picker).findByRole('option', { name: /Bravo/ })
    expect(
      within(picker).queryByRole('option', { name: /Aardvark/ }),
    ).toBeNull()
    fireEvent.keyDown(picker, { key: 'Escape' })
    fireEvent.change(screen.getByPlaceholderText(/Depth-filter/), {
      target: { value: 'Depth-filter clarification' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create protocol' }))
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/records/rec-1/notebook'),
    )

    const created = rpc.mock.calls.find(
      ([name]) => name === 'create_record_with_blocks',
    )

    expect(created?.[1]).toMatchObject({
      p_project_id: PROJECT,
      p_title: 'Depth-filter clarification',
      p_kind: 'protocol_template',
    })
  })
})
