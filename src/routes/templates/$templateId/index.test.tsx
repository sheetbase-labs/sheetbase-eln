import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import * as sonnerModule from '#/components/ui/sonner'
import { extensionQueryKeys } from '#/lib/extensions/client'
import { notebookTemplateDataClient } from '#/lib/notebook-template-data'
import type { notebookTemplateDataClient as templateClient } from '#/lib/notebook-template-data'

import { Route } from './index'

const ids = vi.hoisted(() => ({
  template: '00000000-0000-4000-8000-000000000009',
  workspace: '00000000-0000-4000-8000-00000000000a',
  v1: '00000000-0000-4000-8000-000000000001',
  v2: '00000000-0000-4000-8000-000000000002',
  v3: '00000000-0000-4000-8000-000000000003',
  first: '00000000-0000-4000-8000-000000000021',
  second: '00000000-0000-4000-8000-000000000022',
  third: '00000000-0000-4000-8000-000000000023',
}))

const sonner = vi.hoisted(() => ({ toast: vi.fn(), error: vi.fn() }))

const client = vi.hoisted(() => {
  const noRows: unknown[] = []

  return {
    list: vi.fn(async (_resource: string, _query?: string) => noRows),
    count: vi.fn(async () => 0),
    rpc: vi.fn(
      async (
        _name: string,
        _args?: Parameters<(typeof templateClient)['rpc']>[1],
      ) => ({}),
    ),
  }
})

function templateWire() {
  return {
    id: ids.template,
    workspace_id: ids.workspace,
    key: 'depth_filter',
    name: 'Depth-filter clarification screen',
    description: null,
    display_id: 'TPL-006',
    lifecycle: 'active',
    revision: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    created_by_user_id: null,
    updated_by_user_id: null,
  }
}

function placeholder(order: number, key: string, label: string) {
  return {
    id: order === 1 ? ids.first : ids.second,
    kind: 'section_placeholder',
    order,
    key,
    label,
  }
}

interface ConfigurationWire {
  formatVersion: number
  parameters: unknown[]
  parts?: readonly unknown[]
  placements: readonly unknown[]
}

interface StepWire {
  id: string
  kind: string
  order: number
  blockType: string
  payload: { text: string; stepNumber: number }
  partId?: string
}

function configuration(
  placements: readonly unknown[],
  parts?: readonly unknown[],
) {
  const config: ConfigurationWire = {
    formatVersion: 1,
    parameters: [],
    placements,
  }

  if (parts) config.parts = parts

  return config
}

const partIds = {
  treat: '00000000-0000-4000-8000-000000000031',
  verify: '00000000-0000-4000-8000-000000000032',
}

function text(order: number, id: string, heading: string, body: string) {
  return {
    id,
    kind: 'narrative',
    order,
    blockType: 'rich_text',
    payload: {
      doc: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: heading }],
          },
          { type: 'paragraph', content: [{ type: 'text', text: body }] },
        ],
      },
    },
  }
}

function step(order: number, id: string, body: string, partId?: string) {
  const placement: StepWire = {
    id,
    kind: 'narrative',
    order,
    blockType: 'procedure_step',
    payload: { text: body, stepNumber: order },
  }

  if (partId) placement.partId = partId

  return placement
}

interface TemplateVersionRow {
  id: string
  template_id: string
  version: number
  lifecycle: string
  configuration_format_version: number
  configuration: ReturnType<typeof configuration>
  revision: number
  created_at: string
  updated_at: string
  created_by_user_id: string | null
  updated_by_user_id: string | null
  published_at: string | null
  published_by_user_id: string | null
  reason: string | null
  signed_by_user_id: string | null
  signed_meaning: string | null
  signed_at: string | null
  retired_at: string | null
  retired_by_user_id: string | null
}

function templateVersionRow(): TemplateVersionRow {
  return {
    id: ids.v1,
    template_id: ids.template,
    version: 1,
    lifecycle: 'draft',
    configuration_format_version: 1,
    configuration: configuration([]),
    revision: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    created_by_user_id: null,
    updated_by_user_id: null,
    published_at: null,
    published_by_user_id: null,
    reason: null,
    signed_by_user_id: null,
    signed_meaning: null,
    signed_at: null,
    retired_at: null,
    retired_by_user_id: null,
  }
}

function versionWire(
  overrides: Partial<ReturnType<typeof templateVersionRow>> = {},
) {
  return { ...templateVersionRow(), ...overrides }
}

function withVersions(versions: unknown[]) {
  client.list.mockImplementation(async (resource: string) => {
    if (resource === 'notebook_template_versions') return versions

    if (resource === 'notebook_templates') return [templateWire()]

    return []
  })
}

function renderRoute() {
  const Component = Route.options.component

  if (!Component) throw new Error('the template route declares no component')

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  queryClient.setQueryData([...extensionQueryKeys.extensions, 'points'], [])

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/templates/$templateId',
    component: Component,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [`/templates/${ids.template}`],
    }),
    context: { context: { workspace: { id: 'ws-1', role: 'admin' } } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Object.assign(sonner.toast, { error: sonner.error })
  vi.spyOn(sonnerModule, 'toast').mockImplementation(sonner.toast)
  vi.spyOn(notebookTemplateDataClient, 'list').mockImplementation(client.list)
  vi.spyOn(notebookTemplateDataClient, 'count').mockImplementation(client.count)
  vi.spyOn(notebookTemplateDataClient, 'rpc').mockImplementation(client.rpc)
})

afterEach(() => {
  cleanup()
  sonner.toast.mockReset()
  sonner.error.mockReset()
  Object.assign(sonner.toast, { error: sonner.error })
  client.list.mockReset()
  client.rpc.mockReset()
  vi.restoreAllMocks()
})

function savedConfiguration() {
  const call = client.rpc.mock.calls.find(
    ([name]) => name === 'create_notebook_template_version',
  )

  if (!call) throw new Error('The draft was not saved')

  return z
    .custom<{ p_configuration: ReturnType<typeof configuration> }>()
    .parse(call[1]).p_configuration
}

describe('Template notebook', () => {
  it('draws the blocks themselves, with no raw keys or kinds', async () => {
    withVersions([
      versionWire({
        configuration: configuration([
          text(1, ids.first, 'Objective', 'Find the benzonase dose.'),
          step(2, ids.third, 'Add benzonase at 50 U/mL'),
          placeholder(3, 'pressure_dp', 'Pressure and ΔP'),
        ]),
      }),
    ])
    renderRoute()

    expect(await screen.findByText('Find the benzonase dose.')).toBeTruthy()
    expect(screen.getByText('Add benzonase at 50 U/mL')).toBeTruthy()
    expect(screen.getByText('Pressure and ΔP')).toBeTruthy()

    const page = document.body.textContent

    for (const raw of [
      'rich_text',
      'procedure_step',
      'narrative block',
      'pressure_dp',
    ]) {
      expect(page).not.toContain(raw)
    }
  })

  it('shows one part at a time, picked from the parts strip', async () => {
    withVersions([
      versionWire({
        configuration: configuration(
          [
            step(1, ids.first, 'Treat the harvest', partIds.treat),
            step(2, ids.second, 'Run the DNA assay', partIds.verify),
          ],
          [
            { id: partIds.treat, title: 'Treat', dayOffset: 0 },
            { id: partIds.verify, title: 'Verify', dayOffset: 1 },
          ],
        ),
      }),
    ])
    renderRoute()

    const strip = await screen.findByRole('navigation', {
      name: 'Parts of this template',
    })

    expect(within(strip).getByText('Day 1')).toBeTruthy()
    expect(screen.getByText('Treat the harvest')).toBeTruthy()
    expect(screen.queryByText('Run the DNA assay')).toBeNull()

    fireEvent.click(within(strip).getByRole('button', { name: /2\. Verify/ }))

    expect(await screen.findByText('Run the DNA assay')).toBeTruthy()
    expect(screen.queryByText('Treat the harvest')).toBeNull()
  })

  it('says where the template stands in plain words', async () => {
    withVersions([
      versionWire({
        id: ids.v1,
        version: 1,
        lifecycle: 'published',
        published_at: '2026-01-02T00:00:00.000Z',
      }),
      versionWire({ id: ids.v2, version: 2 }),
    ])
    renderRoute()

    expect(await screen.findByText(/Draft\s+v2/)).toBeTruthy()
  })

  it('adds a named section, then saves the draft as a new version', async () => {
    withVersions([
      versionWire({
        id: ids.v1,
        version: 1,
        lifecycle: 'published',
        published_at: '2026-01-02T00:00:00.000Z',
        configuration: configuration([placeholder(1, 'first', 'First')]),
      }),
      versionWire({
        id: ids.v2,
        version: 2,
        configuration: configuration([placeholder(1, 'first', 'First')]),
      }),
    ])
    client.rpc.mockResolvedValue(versionWire({ id: ids.v3, version: 3 }))
    renderRoute()

    fireEvent.click(await screen.findByRole('button', { name: 'Edit parts' }))
    fireEvent.change(screen.getByPlaceholderText('e.g. Pressure and ΔP'), {
      target: { value: 'Pressure and ΔP' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add section' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    fireEvent.click(
      await screen.findByRole('button', { name: 'Save as draft v3' }),
    )

    await waitFor(() => expect(client.rpc).toHaveBeenCalledTimes(1))
    expect(savedConfiguration().placements).toEqual([
      {
        id: ids.first,
        kind: 'section_placeholder',
        order: 1,
        key: 'first',
        label: 'First',
      },
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        kind: 'section_placeholder',
        order: 2,

        key: 'pressure_and_p',
        label: 'Pressure and ΔP',
      },
    ])
    await waitFor(() =>
      expect(sonner.toast).toHaveBeenCalledWith(
        'Saved as v3',
        expect.anything(),
      ),
    )
  })

  it('adds a setting asked when the template is used', async () => {
    withVersions([versionWire()])
    client.rpc.mockResolvedValue(versionWire({ id: ids.v2, version: 2 }))
    renderRoute()

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Edit what’s asked when used',
      }),
    )
    fireEvent.change(screen.getByPlaceholderText('e.g. Sample'), {
      target: { value: 'Run count' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), {
      target: { value: 'integer' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }))
    expect(screen.getAllByText('Run count').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft v2' }))

    await waitFor(() => expect(client.rpc).toHaveBeenCalledTimes(1))
    expect(savedConfiguration().parameters).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        key: 'run_count',
        label: 'Run count',
        required: false,
        type: { kind: 'scalar', valueType: 'integer' },
        constraints: {},
      },
    ])
  })

  it('names a failed save and keeps the edits', async () => {
    withVersions([versionWire()])
    client.rpc.mockRejectedValue(new Error('template revision changed'))
    renderRoute()

    fireEvent.click(await screen.findByRole('button', { name: 'Edit parts' }))
    fireEvent.change(screen.getByPlaceholderText('e.g. Pressure and ΔP'), {
      target: { value: 'Notes' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add section' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft v2' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Couldn’t save the new version')
    expect(alert.textContent).toContain('template revision changed')
    expect(sonner.toast).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Save as draft v2' }),
    ).toBeTruthy()
  })
})
