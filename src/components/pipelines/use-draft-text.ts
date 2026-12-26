import { useState } from 'react'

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
): { text: string; read: (text: string) => T } {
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
