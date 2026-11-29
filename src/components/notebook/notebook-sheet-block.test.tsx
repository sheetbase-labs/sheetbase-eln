import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'

import { DataClientError } from '#/lib/data-client'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import type { SheetInstance } from '#/lib/sheet-instance-data'

import {
  FrozenSheetEvidencePanel,
  NotebookSheetBlock,
} from './notebook-sheet-block'
import { sheetInstanceEmbedErrorMessage } from './sheet-embed-error'

const transport = vi.hoisted(() => {
  const http = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', http)

  return http
})

beforeEach(() => {
  transport.mockReset()
  transport.mockResolvedValue(Response.json([]))
})

afterEach(() => cleanup())

const record: NotebookRecord = {
  id: 'r1',
  projectId: 'p1',
  kind: 'experiment',
  identifier: 'EXP-2025-0001',
  title: 'Virus Stability at 4C',
  status: 'in-progress',
  tags: [],
  structureVersion: 1,
  metadataVersion: 1,
  createdAt: '2026-07-18T12:00:00.000Z',
  updatedAt: '2026-07-18T13:00:00.000Z',
  archivedAt: null,
  deletedAt: null,
  createdByUserId: 'u1',
  updatedByUserId: null,
  properties: {},
  lockedAt: null,
  lockedByRevisionId: null,
}

const fieldId = '10000000-0000-4000-8000-000000000004'
const rowId = '10000000-0000-4000-8000-000000000005'

const frozen: FrozenSheetEvidence = {
  blockId: 'b1',
  instanceId: '20000000-0000-4000-8000-000000000001',
  instanceRevision: 3,
  sourceDefinitionVersionId: null,
  instanceState: {
    localFields: [{ fieldId, key: 'observation', label: 'Observation' }],
    localValues: { [rowId]: { [fieldId]: 'independent value' } },
    presentation: { columnOrder: [fieldId], hiddenColumnIds: [] },
  },
  datasetBindings: [],
}

describe('FrozenSheetEvidencePanel', () => {
  it('renders a labelled read-only grid without Instance UUIDs', () => {
    render(<FrozenSheetEvidencePanel evidence={frozen} />)
    expect(
      screen.getByRole('region', { name: 'Frozen sheet evidence' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('columnheader', { name: 'Observation' }),
    ).toBeTruthy()
    expect(screen.getByText('independent value')).toBeTruthy()
    expect(screen.getByRole('status').textContent).not.toContain(
      frozen.instanceId,
    )
    expect(screen.queryByText('Technical detail')).toBeNull()
  })

  it('selects stable submitted cell, row and range identities in asymmetric display order', () => {
    const onCommentTarget = vi.fn()
    const secondRow = '10000000-0000-4000-8000-000000000006'
    const secondField = '10000000-0000-4000-8000-000000000007'
    render(
      <FrozenSheetEvidencePanel
        evidence={{
          ...frozen,
          composedGrid: {
            columns: [
              { id: secondField, label: 'Yield' },
              { id: fieldId, label: 'Sample' },
            ],
            rowKeys: [secondRow, rowId],
            rows: [
              ['94', 'B'],
              ['13', 'A'],
            ],
          },
        }}
        onCommentTarget={onCommentTarget}
      />,
    )

    const submit = screen.getByRole('button', {
      name: 'Comment on frozen selection',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Select Sample row 1' }))
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true'),
    ).toHaveLength(1)
    fireEvent.click(submit)
    expect(onCommentTarget).toHaveBeenLastCalledWith({
      targetKind: 'sheet_cell',
      target: {
        instanceId: frozen.instanceId,
        rowKeys: [secondRow],
        fieldIds: [fieldId],
      },
    })
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Frozen comment target' }),
      { target: { value: 'sheet_row' } },
    )
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true'),
    ).toHaveLength(2)
    fireEvent.click(submit)
    expect(onCommentTarget).toHaveBeenLastCalledWith({
      targetKind: 'sheet_row',
      target: {
        instanceId: frozen.instanceId,
        rowKeys: [secondRow],
        fieldIds: [],
      },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Select Yield row 2' }),
      { shiftKey: true },
    )
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Frozen comment target' }),
      { target: { value: 'sheet_range' } },
    )
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true'),
    ).toHaveLength(4)
    expect(screen.getByText('Selected target: 2 rows · 2 fields')).toBeTruthy()
    fireEvent.click(submit)
    expect(onCommentTarget).toHaveBeenLastCalledWith({
      targetKind: 'sheet_range',
      target: {
        instanceId: frozen.instanceId,
        rowKeys: [rowId, secondRow],
        fieldIds: [fieldId, secondField],
      },
    })
  })

  it('in the reading room comments on one row or suggests an edit to one cell', () => {
    const onCommentTarget = vi.fn()
    const secondRow = '10000000-0000-4000-8000-000000000006'
    render(
      <FrozenSheetEvidencePanel
        compact
        evidence={{
          ...frozen,
          composedGrid: {
            columns: [{ id: fieldId, label: 'Sample' }],
            rowKeys: [rowId, secondRow],
            rows: [['A'], ['B']],
          },
        }}
        onCommentTarget={onCommentTarget}
      />,
    )

    // Nothing is offered until a cell is selected.
    expect(
      screen.queryByRole('button', { name: 'Comment on this row' }),
    ).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Select Sample row 2' }))

    fireEvent.click(screen.getByRole('button', { name: 'Comment on this row' }))
    expect(onCommentTarget).toHaveBeenLastCalledWith({
      targetKind: 'sheet_row',
      target: {
        instanceId: frozen.instanceId,
        rowKeys: [secondRow],
        fieldIds: [],
      },
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Suggest edit to this cell' }),
    )
    expect(onCommentTarget).toHaveBeenLastCalledWith(
      {
        targetKind: 'sheet_cell',
        target: {
          instanceId: frozen.instanceId,
          rowKeys: [secondRow],
          fieldIds: [fieldId],
        },
      },
      { quote: 'B' },
    )
  })

  it('shows positional historical values without inventing selectable identities', () => {
    const onCommentTarget = vi.fn()
    render(
      <FrozenSheetEvidencePanel
        evidence={{
          ...frozen,
          composedGrid: {
            columns: [{ id: fieldId, label: 'Observation' }],
            rows: [['historical value']],
          },
        }}
        onCommentTarget={onCommentTarget}
      />,
    )
    expect(screen.getByText('historical value')).toBeTruthy()
    expect(screen.getByText(/Cell comments aren’t available/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Select/ })).toBeNull()
    expect(onCommentTarget).not.toHaveBeenCalled()
  })
})

describe('NotebookSheetBlock', () => {
  const sheetBlock: NotebookBlock = {
    id: 'b1',
    recordId: record.id,
    type: 'sheet',
    payload: { instanceId: frozen.instanceId },
    payloadSchemaVersion: 1,
    order: 1,
    version: 1,
  }

  it.each([
    {
      record: { ...record, lockedAt: '2026-10-04T12:00:00Z' },
      evidence: undefined,
    },
    { record, evidence: null },
  ])(
    'does not mount live queries when locked or historical evidence is missing',
    ({ record: notebook, evidence }) => {
      render(
        <NotebookSheetBlock
          block={sheetBlock}
          record={notebook}
          readOnly
          frozenEvidence={evidence}
        />,
      )
      expect(screen.getByRole('status').textContent).toContain(
        'Frozen sheet evidence is unavailable',
      )
      expect(
        screen.queryByRole('button', { name: 'More sheet tools' }),
      ).toBeNull()
      expect(transport).not.toHaveBeenCalled()
    },
  )

  it('uses frozen evidence even when the historical block has no live Instance address', () => {
    render(
      <NotebookSheetBlock
        block={{ ...sheetBlock, payload: {} }}
        record={record}
        frozenEvidence={frozen}
      />,
    )
    expect(screen.getByText('independent value')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'More sheet tools' }),
    ).toBeNull()
    expect(transport).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    'preserves a legitimate live preview with readOnly=%s',
    async (readOnly) => {
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
      })

      client.setQueryData(['sheet-instance', frozen.instanceId], {
        id: frozen.instanceId,
        workspaceId: 'ws-1',
        projectId: record.projectId,
        notebookRecordId: record.id,
        lifecycle: 'active',
        sourceDefinitionVersionId: null,
        name: 'Live preview',
        description: null,
        revision: 1,
        duplicatedFromInstanceId: null,
        createdAt: '2026-11-09T00:00:00Z',
        updatedAt: '2026-11-09T00:00:00Z',
        createdByUserId: 'u1',
        updatedByUserId: null,
        state: {
          bindings: [],
          localFields: [],
          localValues: {},
          calculationOverrides: {},
          provenance: { createdFrom: 'ad_hoc' },
          presentation: {
            columnOrder: [],
            hiddenColumnIds: [],
            columnWidths: {},
            frozenColumnCount: 0,
            density: 'standard',
            filters: [],
            sorts: [],
          },
        },
      } satisfies SheetInstance)
      client.setQueryData(['sheet-instance-embeddings', frozen.instanceId], {
        embeddings: [],
        count: 1,
      })
      client.setQueryData(
        ['sheet-cell-conflicts', frozen.instanceId, 'open'],
        [],
      )

      const root = createRootRoute({
        beforeLoad: () => ({ auth: null }),
        component: () => (
          <NotebookSheetBlock
            block={sheetBlock}
            record={record}
            readOnly={readOnly}
          />
        ),
      })

      const router = createRouter({
        routeTree: root,
        history: createMemoryHistory({ initialEntries: ['/'] }),
      })

      await router.load()
      render(
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      )
      expect(await screen.findByText('Live preview')).toBeTruthy()
      expect(
        screen
          .getByRole('link', { name: 'Open full sheet' })
          .getAttribute('href'),
      ).toBe(`/sheets/${frozen.instanceId}?projectId=p1`)
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'More sheet tools' }))
      expect(
        Boolean(
          await screen
            .findByRole('menuitem', { name: /^Paste data/ })
            .catch(() => null),
        ),
      ).toBe(!readOnly)
      client.clear()
    },
  )

  it('does not offer a conversion path when the block has no Instance', () => {
    const block: NotebookBlock = {
      id: 'b1',
      recordId: record.id,
      type: 'sheet',
      payload: {},
      payloadSchemaVersion: 1,
      order: 1,
      version: 1,
    }

    render(<NotebookSheetBlock block={block} record={record} />)
    expect(screen.getByText('This block has no sheet.')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Convert to Sheet Instance' }),
    ).toBeNull()
  })
})

describe('sheetInstanceEmbedErrorMessage', () => {
  it('distinguishes permission, missing, and parse failures', () => {
    expect(
      sheetInstanceEmbedErrorMessage(
        new DataClientError('forbidden', 'no', 403),
        false,
      ),
    ).toMatch(/permission/)
    expect(sheetInstanceEmbedErrorMessage(undefined, true)).toMatch(
      /couldn’t be found/,
    )
    expect(
      sheetInstanceEmbedErrorMessage(
        Object.assign(new Error('Invalid input'), { name: 'ZodError' }),
        false,
      ),
    ).toMatch(/expected format/)
  })
})
