import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { Muted, Section } from '#/components/ui/layout'
import {
  CheckRow,
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'

const meta = {
  title: 'Settings/Page chrome',
  decorators: [
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const noop = () => {}

export const Page: Story = {
  render: () => (
    <>
      <SettingsHeader
        title="General"
        count="4"
        actions={
          <Button variant="primary" onClick={noop}>
            Save changes
          </Button>
        }
      >
        TB-02 programme · changes apply to everyone in it
      </SettingsHeader>
      <SettingsBody>
        <Section title="Workspace">
          <Muted>
            Name, site, time zone and the formats records display in.
          </Muted>
          <CheckRow
            title="Require approval before publishing dataset versions"
            body="When enabled, the current draft needs completed approval before publication."
            checked
            onCheckedChange={noop}
          />
          <CheckRow
            title="Allow offline editing on this workspace’s devices"
            body="Edits sync when the device reconnects. Conflicts are shown to both people."
            checked={false}
            onCheckedChange={noop}
          />
          <CheckRow
            title="Keep archived datasets readable"
            body="An archived dataset stays citable; only a workspace admin can change this."
            checked={false}
            disabled
            onCheckedChange={noop}
          />
        </Section>
      </SettingsBody>
    </>
  ),
}

export const QuietHeader: Story = {
  render: () => (
    <>
      <SettingsHeader title="Project access" border={false}>
        Who can open each project. Roles decide what they can do there.
      </SettingsHeader>
      <SettingsBody>
        <Muted>Nothing is filtered out of this page.</Muted>
      </SettingsBody>
    </>
  ),
}
