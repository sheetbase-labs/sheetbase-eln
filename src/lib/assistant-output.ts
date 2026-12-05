const TOOL_CALL_SPAN =
  /<\|(?:tool_call_start|tool_calls_begin|python_tag)\|>[\s\S]*?<\|(?:tool_call_end|tool_calls_end|eom_id|eot_id)\|>/g

const OPEN_TOOL_CALL =
  /<\|(?:tool_call_start|tool_calls_begin|python_tag)\|>[\s\S]*$/

const SPECIAL_TOKEN = /<\|[a-z0-9_ ]{1,40}\|>/gi

const PARTIAL_TOKEN = /<(?:\|[a-z0-9_ ]{0,40})?$/i

export function cleanAnswer(raw: string, final: boolean): string {
  let text = raw.replace(TOOL_CALL_SPAN, '').replace(OPEN_TOOL_CALL, '')
  text = text.replace(SPECIAL_TOKEN, '')

  if (!final) text = text.replace(PARTIAL_TOKEN, '')

  return text
}

export const EMPTY_ANSWER_MESSAGE =
  'I could not put together an answer from that. Try asking about a specific record, sample or experiment, or open the page you mean and ask again.'

export class AnswerCleaner {
  private raw = ''
  private released = 0

  push(delta: string): string {
    this.raw += delta

    return this.release(false)
  }

  finish(): string {
    return this.release(true)
  }

  get hasContent(): boolean {
    return cleanAnswer(this.raw, true).trim().length > 0
  }

  private release(final: boolean): string {
    const clean = cleanAnswer(this.raw, final)

    if (clean.length <= this.released) return ''
    const next = clean.slice(this.released)
    this.released = clean.length

    return next
  }
}
