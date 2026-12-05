import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import type { saveExperimentAsTemplate } from '#/lib/experiment-to-template'
import { SaveAsTemplateDialog } from './save-as-template-dialog'

const save =
  vi.fn<
    (
      client: Parameters<typeof saveExperimentAsTemplate>[0],
      input: Parameters<typeof saveExperimentAsTemplate>[1],
    ) => Promise<{ template: { id: string; name: string }; leftOut: string[] }>
  >()

afterEach(cleanup)

beforeEach(() => {
  save.mockReset()
})

const experiment = {
  id: '00000000-0000-4000-8000-000000000001',
  workspace_id: '00000000-0000-4000-8000-000000000002',
  identifier: 'EXP-0142',
  title: 'Harvest clarification',
}

function renderDialog() {
  const root = createRootRoute()

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
  })

  const template = createRoute({
    getParentRoute: () => root,
    path: '/templates/$templateId',
  })

  const router = createRouter({
    routeTree: root.addChildren([index, template]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(
    <RouterContextProvider router={router}>
      <QueryClientProvider client={new QueryClient()}>
        <SaveAsTemplateDialog
          open
          onOpenChange={() => undefined}
          experiment={experiment}
          saveExperiment={save}
        />
        <Toaster />
      </QueryClientProvider>
    </RouterContextProvider>,
  )

  return router
}

describe('SaveAsTemplateDialog', () => {
  it('saves with a key made from the name, says what was left out and opens the template', async () => {
    const user = userEvent.setup()
    save.mockResolvedValue({
      template: { id: 'tpl-1', name: 'Harvest clarification' },
      leftOut: ['2 charts'],
    })
    const router = renderDialog()
    await user.click(
      await screen.findByRole('button', { name: 'Save as template' }),
    )
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          experimentId: experiment.id,
          workspaceId: experiment.workspace_id,
          key: 'harvest_clarification',
          name: 'Harvest clarification',
        }),
      ),
    )
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/templates/tpl-1'),
    )
    expect(await screen.findByText(/Not carried over: 2 charts/)).toBeTruthy()
  })

  it('will not save with a key the server would refuse', async () => {
    const user = userEvent.setup()
    renderDialog()
    const key = await screen.findByDisplayValue('harvest_clarification')
    await user.clear(key)
    await user.type(key, 'Bad Key')
    const button = screen.getByRole('button', { name: 'Save as template' })
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })
})
