import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginRuntimeDialog } from '#/components/settings/plugin-runtime-dialog'
import { DEFAULT_PLUGIN_LIMITS } from '#/lib/extensions/runtime-config'
import type { PluginRuntimeInfo } from '#/lib/extensions/runtime-config'

const info: PluginRuntimeInfo = {
  extensionId: '0198d970-e266-4000-8000-0000000000b1',
  requirements: ['rdkit>=2024.3', 'biopython==1.84'],
  network: ['eutils.ncbi.nlm.nih.gov', '*.ebi.ac.uk'],
  overrides: { timeoutSeconds: 1800 },
  limits: { ...DEFAULT_PLUGIN_LIMITS, timeoutSeconds: 1800 },
  environment: {
    state: 'ready',
    error: null,
    packages: { rdkit: '2024.9.4', biopython: '1.84' },
  },
  remote: null,
}

const meta = {
  title: 'Settings/Plugin Python settings',
  component: PluginRuntimeDialog,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    name: 'Structure tools',
    info,
    loading: false,
    onClose: () => {},
  },
} satisfies Meta<typeof PluginRuntimeDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Installed: Story = {}

export const InstallFailed: Story = {
  args: {
    info: {
      ...info,
      overrides: {},
      limits: { ...DEFAULT_PLUGIN_LIMITS },
      environment: {
        state: 'failed',
        error: 'No matching distribution found for rdkit>=2024.3',
        packages: null,
      },
    },
  },
}

export const NoPackages: Story = {
  args: {
    info: {
      ...info,
      requirements: [],
      network: [],
      overrides: {},
      limits: { ...DEFAULT_PLUGIN_LIMITS },
      environment: { state: 'none', error: null, packages: null },
    },
  },
}

export const AtAnAddress: Story = {
  args: {
    info: {
      ...info,
      requirements: [],
      network: [],
      environment: { state: 'none', error: null, packages: null },
      remote: {
        url: 'https://tools.example.org/sheetbase',
        allowPrivate: false,
      },
    },
  },
}

export const AtAPrivateAddress: Story = {
  args: {
    info: {
      ...info,
      requirements: [],
      network: [],
      environment: { state: 'none', error: null, packages: null },
      remote: { url: 'http://10.0.4.17:8080/sheetbase', allowPrivate: true },
    },
  },
}
