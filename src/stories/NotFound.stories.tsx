import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { NotFound } from '#/components/shell/not-found'
import { screenRoutes } from './screen-stories'

const MISSING_DATASET_ID = '0198d970-e266-4000-8000-0000000000f1'
const MISSING_INSTRUMENT_ID = '0198d970-e266-4000-8000-0000000000f2'

const meta = {
  title: 'Shell/Not found',
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function sandboxRouter(router: {
  route: ReturnType<typeof screenRoutes>
  path: string
  params?: Record<string, string>
}): NonNullable<Story['parameters']> {
  // SAFETY: the framework's parameters type can only describe the app's own route tree, which a sandbox story does not mount; `tanstack.router` is the single key written here and Storybook's TanStack decorator reads it directly.
  return { tanstack: { router } } as NonNullable<Story['parameters']>
}

export const InsideARecord: Story = {
  parameters: sandboxRouter({
    route: screenRoutes('/datasets/$datasetId', ['/search']),
    path: '/datasets/$datasetId',
    params: { datasetId: MISSING_DATASET_ID },
  }),
  render: () => <NotFound />,
}

export const UnknownRecord: Story = {
  parameters: sandboxRouter({
    route: screenRoutes('/instruments/$instrumentId', ['/search']),
    path: '/instruments/$instrumentId',
    params: { instrumentId: MISSING_INSTRUMENT_ID },
  }),
  render: () => <NotFound />,
}

export const UnknownAddress: Story = {
  parameters: sandboxRouter({
    route: screenRoutes('/reports/q3', ['/search', '/']),
    path: '/reports/q3',
  }),
  render: () => <NotFound />,
}
