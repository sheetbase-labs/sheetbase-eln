import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AssistantLink } from '#/components/assist/chat/assistant-link'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '#/components/assist/chat/conversation'
import {
  Message,
  MessageActions,
  MessageContent,
  MessageResponse,
} from '#/components/assist/chat/message'
import { PromptBox } from '#/components/assist/chat/prompt-box'
import { Button } from '#/components/ui/button'

const meta = {
  title: 'Assistant/Chat primitives',
  parameters: { layout: 'fullscreen' },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const ANSWER = `Two of the three runs are within range.

- **Run 1** titre 4.1e6 PFU/mL
- **Run 2** titre 3.9e6 PFU/mL
- **Run 3** titre 2.2e6 PFU/mL, below the 3e6 limit

Run 3 is the one to look at first.`

export const Turns: Story = {
  render: () => (
    <div className="flex h-[480px] w-[440px] flex-col border border-border">
      <Conversation>
        <ConversationContent>
          <Message from="user">
            <MessageContent>Which runs are out of range?</MessageContent>
          </Message>
          <Message from="assistant">
            <MessageContent>
              <MessageResponse>{ANSWER}</MessageResponse>
            </MessageContent>
            <MessageActions>
              <Button size="sm" variant="quiet">
                Copy
              </Button>
            </MessageActions>
          </Message>
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    </div>
  ),
}

export const Links: Story = {
  render: () => (
    <div className="w-[440px] p-4">
      <MessageResponse mode="static">
        {
          'Open [EXP-4302](/records/EXP-4302), the [AI settings](/settings/ai) or [the docs](https://example.com/docs).'
        }
      </MessageResponse>
      <p className="mt-3 text-body">
        <AssistantLink href="/records/EXP-4302">EXP-4302</AssistantLink>
      </p>
    </div>
  ),
}

export const ScrollsToLatest: Story = {
  render: () => (
    <div className="flex h-[320px] w-[440px] flex-col border border-border">
      <Conversation>
        <ConversationContent>
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="flex flex-col gap-3">
              <Message from="user">
                <MessageContent>Question {index + 1}</MessageContent>
              </Message>
              <Message from="assistant">
                <MessageContent>
                  <MessageResponse>{`Answer ${index + 1}: ${ANSWER.split('\n')[0]}`}</MessageResponse>
                </MessageContent>
              </Message>
            </div>
          ))}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    </div>
  ),
}

function Box(props: { busy?: boolean; disabled?: boolean; initial?: string }) {
  const [value, setValue] = useState(props.initial ?? '')

  return (
    <div className="w-[420px]">
      <PromptBox
        value={value}
        onChange={setValue}
        onSubmit={() => setValue('')}
        onStop={() => {}}
        busy={props.busy ?? false}
        disabled={props.disabled ?? false}
        placeholder="Ask about this page"
      />
    </div>
  )
}

export const PromptEmpty: Story = { render: () => <Box /> }

export const PromptWithText: Story = {
  render: () => (
    <Box
      initial={'Which runs are out of range?\nAnd which analyst ran them?'}
    />
  ),
}

export const PromptBusy: Story = {
  render: () => <Box busy initial="Summarise the week" />,
}

export const PromptDisabled: Story = { render: () => <Box disabled /> }
