import type { UIMessage } from 'ai'

import type { AssistantSource, AssistantUsage } from './assistant'
import type { AttachmentRef } from './assistant-attachments'
import type { ChatTurn } from './ai-providers/types'
import { cardLines } from './assistant-card-outcomes'

export interface AssistantMessageMetadata {
  mode?: 'built-in' | 'provider'
  providerProfile?: string | null
  sources?: AssistantSource[]
  usage?: AssistantUsage

  attachments?: AttachmentRef[]
}

export type AssistantUIMessage = UIMessage<AssistantMessageMetadata>

export const ASSISTANT_MAX_QUESTION_CHARS = 2_000

export const ASSISTANT_CHAT_PATH = '/api/assistant/chat'

export function messageText(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
}

export function toChatTurns(messages: UIMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = []

  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') continue
    const text = messageText(message).trim()

    const cards = message.role === 'assistant' ? cardLines(message) : []

    const content =
      cards.length === 0
        ? text
        : `${text}\n\n[Cards you showed with this answer, and what became of them (APPLIED means it exists; if you need the earlier chats' cards use the assistant-created tool): ${cards.join('; ')}]`.trim()

    if (content === '') continue
    turns.push({ role: message.role, content })
  }

  return turns
}
