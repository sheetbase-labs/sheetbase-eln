import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginAdds } from '#/components/settings/plugin-adds'

const meta = {
  title: 'Settings/Plugin adds',
  component: PluginAdds,
  tags: ['autodocs'],
  args: {
    manifest: {
      id: 'acme.cell-count',
      name: 'Cell count',
      version: '1.2.0',
      runtime: 'python',
      contributions: {
        operations: [
          {
            id: 'count',
            title: 'Count cells',
            description: 'Counts cells in a haemocytometer image.',
            kind: 'read',
            inputs: [],
            outputs: [],
            run: 'cells:count',
          },
        ],
        'record-actions': [
          {
            id: 'summarise',
            title: 'Summarise this record',
            description: 'Writes a short summary of the record.',
            run: 'cells:summarise',
          },
        ],
        'assistant-knowledge': [
          {
            id: 'naming',
            title: 'How we name things',
            text: 'Flasks are named by passage, then date.',
          },
        ],
      },
    },
  },
} satisfies Meta<typeof PluginAdds>

export default meta

type Story = StoryObj<typeof meta>

export const ThreePlaces: Story = {}

export const Nothing: Story = { args: { manifest: { contributions: {} } } }
