import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SuggestionBody } from '#/components/comments/suggestion-body'
import { SuggestEditComposer } from '#/components/review/suggest-edit-composer'
import { encodeSuggestion } from '#/lib/review-suggestion'

/**
 * Suggesting an edit in the reading room: the selected words come back in a
 * box to edit, with an optional reason. The suggestion joins the review's
 * drafts and goes to the author with the decision.
 */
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

/** The words as submitted, ready to change. */
export const Default: Story = {}

/** How the author reads a suggestion: old words struck beside the new. */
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
