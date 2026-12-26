import { useState } from 'react'

interface DraftText<T> {
  text: string
  read: (text: string) => T
}

/** A number field's value: undefined while it is empty or not yet a number. */
export const readNumber = (text: string): number | undefined =>
  text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : undefined

/** A whole number from 1 to `max`; anything else becomes the nearest one. */
export const readWithin = (max: number) => (text: string) =>
  Math.min(max, Math.max(1, Math.round(Number(text) || 1)))

export const formatNumber = (value: number | undefined): string =>
  value?.toString() ?? ''

export const readList = (text: string): string[] =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)

/**
 * Keeps what a person has typed in a field whose value is stored in another
 * shape (a number, a list). Without it "0." is stored as 0, drawn back as "0",
 * and a decimal can never be finished. The typed text is shown for as long as
 * it still means the stored value; a change from elsewhere replaces it.
 */
export function useDraftText<T>(
  value: T,
  format: (value: T) => string,
  parse: (text: string) => T,
): DraftText<T> {
  const [typed, setTyped] = useState<string | null>(null)

  const text =
    typed !== null && JSON.stringify(parse(typed)) === JSON.stringify(value)
      ? typed
      : format(value)

  return {
    text,
    read: (next) => {
      setTyped(next)

      return parse(next)
    },
  }
}
