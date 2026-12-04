import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, userEvent, within } from 'storybook/test'

import { SettingsNotifications } from '#/components/settings/settings-notifications'
import {
  defaultPreferences,
  notificationPreferencesQueryKeys,
} from '#/lib/notification-preferences'
import type {
  NotificationPreference,
  NotificationTiming,
} from '#/lib/notification-preferences'
import { holdRead, screenQueryClient, withApiReads } from './screen-stories'
import type { ReadSeed } from './screen-stories'

const savedRows: NotificationPreference[] = defaultPreferences().map((row) =>
  row.eventType === 'validation_error'
    ? { ...row, email: false, digest: true }
    : row.eventType === 'material_expiring'
      ? { ...row, inApp: false, email: false, digest: true }
      : row,
)

const savedTiming: NotificationTiming = {
  quietHoursStart: '19:00',
  quietHoursEnd: '07:00',
  digestTime: '08:30',
}

const meta = {
  title: 'Settings/Notifications',
  decorators: [
    withApiReads('error'),
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function provider(data: ReadSeed[], refused = false) {
  const client = screenQueryClient({ data })

  if (refused) {
    holdRead(client, notificationPreferencesQueryKeys.preferences(), 'denied')
    holdRead(client, notificationPreferencesQueryKeys.timing(), 'denied')
  }

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

const saved: ReadSeed[] = [
  {
    key: notificationPreferencesQueryKeys.preferences(),
    value: savedRows,
  },
  { key: notificationPreferencesQueryKeys.timing(), value: savedTiming },
]

export const Saved: Story = {
  decorators: [provider(saved)],
  render: () => <SettingsNotifications />,
}

export const UnsavedEdit: Story = {
  decorators: [provider(saved)],
  render: () => <SettingsNotifications />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('checkbox', {
        name: 'Validation error in your data email',
      }),
    )
    await expect(
      canvas.getByRole('button', { name: 'Save changes' }),
    ).toBeEnabled()
  },
}

export const DefaultsOnly: Story = {
  decorators: [provider([], true)],
  render: () => <SettingsNotifications />,
}
