import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { fn } from 'storybook/test'

import { PluginCatalogueList } from '#/components/settings/plugin-catalogue'
import type { CatalogueEntryView } from '#/lib/extensions/catalogue-client'

const entries: CatalogueEntryView[] = [
  {
    entry: 'plugins/chemistry',
    source: 'included',
    name: 'Chemistry',
    version: '1.0.0',
    description:
      'Draw a structure in any field and find compounds by substructure.',
    permissions: ['records:read'],
    adds: [
      { point: 'operations', items: [{ id: 'describe' }, { id: 'search' }] },
    ],
    trust: { state: 'verified', signer: 'Sheetbase' },
    installed: { version: '1.0.0', status: 'enabled' },
  },
  {
    entry: 'examples/cell-count',
    source: 'example',
    name: 'Cell count',
    version: '1.1.0',
    description: 'Cell viability and counts from a hemocytometer.',
    permissions: [],
    adds: [{ point: 'operations', items: [{ id: 'viability' }] }],
    trust: { state: 'unsigned' },
    installed: null,
  },
]

const meta = {
  title: 'Settings/Plugin catalogue',
  component: PluginCatalogueList,
  tags: ['autodocs'],
  args: { entries, onChoose: fn() },
} satisfies Meta<typeof PluginCatalogueList>

export default meta

type Story = StoryObj<typeof meta>

export const Catalogue: Story = {}
