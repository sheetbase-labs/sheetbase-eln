import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FavouriteMenuItem } from '#/components/favourites/favourite-menu-item'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { favouritesQueryKeys } from '#/lib/favourites'
import { screenQueryClient, stubDataClient } from './screen-stories'

const OBJECT_ID = '0198d970-e266-4000-8000-000000000e14'

function withFavourites(favourited: boolean) {
  const client = screenQueryClient({
    data: [
      {
        key: favouritesQueryKeys.list(),
        value: favourited
          ? [
              {
                kind: 'record',
                id: OBJECT_ID,
                createdAt: '2026-11-01T09:00:00.000Z',
              },
            ]
          : [],
      },
    ],
  })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

const meta = {
  title: 'Favourites/Toggle',
  component: FavouriteToggle,
  tags: ['autodocs'],
  args: { kind: 'record', objectId: OBJECT_ID, client: stubDataClient() },
} satisfies Meta<typeof FavouriteToggle>

export default meta

type Story = StoryObj<typeof meta>

export const NotFavourited: Story = { decorators: [withFavourites(false)] }

export const Favourited: Story = { decorators: [withFavourites(true)] }

export const NoObject: Story = {
  args: { objectId: null },
  decorators: [withFavourites(false)],
}

/** Shown below 768 px only, where the button gives way to the menu. */
export const InAPhoneMenu: Story = {
  decorators: [withFavourites(false)],
  render: ({ kind, objectId, client }) => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger
        render={<Button icon="more" aria-label="More actions" />}
      />
      <DropdownMenuContent>
        <FavouriteMenuItem kind={kind} objectId={objectId} client={client} />
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}
