import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CheckStep } from '#/components/move-in/check-step'
import { ColumnsStep } from '#/components/move-in/columns-step'
import { FilesStep } from '#/components/move-in/files-step'
import { MoveInMenuItem } from '#/components/move-in/move-in-entry'
import { MoveInPage } from '#/components/move-in/move-in-page'
import type { MoveOptions } from '#/components/move-in/move-options'
import { ValuesStep } from '#/components/move-in/values-step'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { checkMove } from '#/lib/move-in/check'
import type { MoveFile } from '#/lib/move-in/check'
import { EMPTY_DRAFT, valueRows } from '#/lib/move-in/draft'
import type { MoveDraft } from '#/lib/move-in/draft'
import { guessColumns, guessKind } from '#/lib/move-in/guess'
import { MOVE_KINDS } from '#/lib/move-in/kinds'
import { templateCsv, templateFileName } from '#/lib/move-in/templates'
import { screenQueryClient, screenRoutes } from './screen-stories'

/** One file per kind, read from the downloadable templates. */
function templateFile(kind: (typeof MOVE_KINDS)[number]): MoveFile {
  const [head = '', row = ''] = templateCsv(kind).split('\n')
  const headers = head.split(',')

  const cells = row
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((c) => c.replace(/^"|"$/g, ''))

  const name = templateFileName(kind)
  const found = guessKind(name, headers)

  return {
    id: kind,
    name,
    kind: found,
    headers,
    rows: [cells],
    columns: guessColumns(found, headers, [cells]).map(({ target, unit }) => ({
      target,
      unit,
    })),
  }
}

const files = MOVE_KINDS.map(templateFile)

const draft: MoveDraft = {
  ...EMPTY_DRAFT,
  source: 'Old LIMS',
  files,
}

const check = checkMove(files, {
  choices: new Map(),
  fixes: new Map(),
  alreadyIn: new Map(),
})

const options: MoveOptions = {
  members: [{ id: 'u1', label: 'Ada Scientist' }],
  projects: [{ id: 'p1', label: 'Antibody panel' }],
  terms: [{ id: 'serum', label: 'Serum' }],
  rooms: [{ id: 'r1', label: 'Cold room' }],
  loading: false,
}

const meta = {
  title: 'Settings/Move your lab in',
  component: FilesStep,
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/settings/lab/move-in', [
          '/settings/lab/move-in/$moveId',
        ]),
        path: '/settings/lab/move-in',
      },
    },
  },
  args: { draft, check, options },
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient({ read: 'pending' })}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof FilesStep>

export default meta

type Story = StoryObj<typeof meta>

export const Files: Story = {}

export const NoFilesYet: Story = {
  args: { draft: EMPTY_DRAFT, check: null },
}

export const Columns: Story = {
  render: () => <ColumnsStep draft={draft} />,
}

export const Values: Story = {
  render: () => (
    <ValuesStep draft={draft} rows={valueRows(files)} options={options} />
  ),
}

export const Check: Story = {
  render: () => <CheckStep draft={draft} check={check} error={null} />,
}

export const CheckFailed: Story = {
  render: () => (
    <CheckStep draft={draft} check={null} error="The connection dropped." />
  ),
}

export const WholePage: Story = {
  render: () => <MoveInPage workspaceId="ws-1" />,
}

export const ImportMenuEntry: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger>Import</DropdownMenuTrigger>
      <DropdownMenuContent>
        <MoveInMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}
