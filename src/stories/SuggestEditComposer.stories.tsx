import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SuggestionBody } from '#/components/comments/suggestion-body'
import { SuggestEditComposer } from '#/components/review/suggest-edit-composer'
import { encodeSuggestion } from '#/lib/review-suggestion'

const meta = {
  title: 'Review/Suggest edit composer',
  component: SuggestEditComposer,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[320px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    quote: 'Titre doubled at 72 h.',
    onAdd: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof SuggestEditComposer>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const AsTheAuthorReadsIt: Story = {
  render: () => (
    <SuggestionBody
      body={encodeSuggestion({
        quote: 'Titre doubled at 72 h.',
        replacement: 'Titre tripled at 72 h.',
        note: 'The plate reader shows three-fold.',
      })}
    />
  ),
}
