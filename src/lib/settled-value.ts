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

  // react-doctor-disable-next-line react-doctor/no-derived-state-effect -- This synchronizes external navigation with an independent typing draft and cancels its queued report; the field cannot be derived from the route value without dropping keystrokes.
  useEffect(() => {
    if (value === sent.current) return
    clearTimeout(timer.current ?? undefined)
    timer.current = null
    sent.current = value
    // react-doctor-disable-next-line react-doctor/no-derived-state -- Text is an independently edited draft; external navigation replaces it and cancels queued typing, while echoes leave newer keystrokes intact.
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
