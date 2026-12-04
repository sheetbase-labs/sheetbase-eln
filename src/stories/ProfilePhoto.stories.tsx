import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ProfilePhoto } from '#/components/settings/profile-photo'
import { AvatarPhotosContext } from '#/lib/avatar-photos-context'
import { screenQueryClient } from './screen-stories'

const meta = {
  title: 'Settings/Profile photo',
  component: ProfilePhoto,
  tags: ['autodocs'],
  args: { userId: 'u1', initials: 'GP', name: 'Gareth Price' },
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient({ data: [] })}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ProfilePhoto>

export default meta

type Story = StoryObj<typeof meta>

export const NoPhoto: Story = {}

export const WithPhoto: Story = {
  decorators: [
    (Story) => (
      <AvatarPhotosContext.Provider value={new Map([['u1', '1']])}>
        <Story />
      </AvatarPhotosContext.Provider>
    ),
  ],
}
