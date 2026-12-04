import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export const SEARCH_SETTLE_MS = 200

export function useSettledValue(
  value: string,
  ms: number,
  onSettle?: (next: string) => void,
) {
  const [text, setText] = useState(value)
  const [settled, setSettled] = useState(value)
  const sent = useRef(value)
  const timer = useRef<number | null>(null)
  const settle = useRef(onSettle)

  useLayoutEffect(() => {
    settle.current = onSettle
  })

  useEffect(() => {
    if (value === sent.current) return
    clearTimeout(timer.current ?? undefined)
    timer.current = null
    sent.current = value

    setText(value)
    setSettled(value)
  }, [value])

  useEffect(() => () => clearTimeout(timer.current ?? undefined), [])

  const setValue = (next: string) => {
    setText(next)
    clearTimeout(timer.current ?? undefined)
    timer.current = window.setTimeout(() => {
      timer.current = null
      sent.current = next
      setSettled(next)
      settle.current?.(next)
    }, ms)
  }

  return { value: text, setValue, settled }
}
