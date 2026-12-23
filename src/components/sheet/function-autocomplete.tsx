import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  extractFunctionPrefix,
  getFunctionSuggestions,
} from '#/lib/function-descriptions'
import type { FunctionSuggestion } from '#/lib/function-descriptions'
import { Card } from '#/components/ui/card'

export interface FunctionInsertResult {
  text: string
  cursor: number
}

interface UseFunctionAutocompleteArgs {
  value: string

  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>

  onInsert: (result: FunctionInsertResult) => void
}

export interface FunctionAutocompleteState {
  isOpen: boolean

  suggestions: FunctionSuggestion[]

  activeIndex: number

  handleKeyDown: (event: React.KeyboardEvent) => void

  selectSuggestion: (index: number) => void

  listRef: React.RefObject<HTMLDivElement | null>
}

export function useFunctionAutocomplete({
  value,
  inputRef,
  onInsert,
}: UseFunctionAutocompleteArgs): FunctionAutocompleteState {
  const [selection, setSelection] = useState({ value, cursor: value.length })

  const [navigation, setNavigation] = useState({
    value,
    cursor: value.length,
    index: 0,
    dismissed: false,
  })

  const listRef = useRef<HTMLDivElement>(null)
  const cursor = selection.value === value ? selection.cursor : value.length
  const prefix = extractFunctionPrefix(value, cursor)

  const currentNavigation =
    navigation.value === value && navigation.cursor === cursor

  const dismissed = currentNavigation && navigation.dismissed

  const suggestions = useMemo(
    () => (prefix && !dismissed ? getFunctionSuggestions(prefix) : []),
    [prefix, dismissed],
  )

  const activeIndex =
    suggestions.length === 0 ? -1 : currentNavigation ? navigation.index : 0

  useEffect(() => {
    const el = inputRef.current

    if (!el) return

    const updateSelection = () => {
      setSelection({
        value: el.value,
        cursor: el.selectionStart ?? el.value.length,
      })
    }

    el.addEventListener('input', updateSelection)
    el.addEventListener('select', updateSelection)
    el.addEventListener('click', updateSelection)
    el.addEventListener('keyup', updateSelection)

    return () => {
      el.removeEventListener('input', updateSelection)
      el.removeEventListener('select', updateSelection)
      el.removeEventListener('click', updateSelection)
      el.removeEventListener('keyup', updateSelection)
    }
  }, [inputRef])

  useEffect(() => {
    if (activeIndex < 0 || !listRef.current) return

    const item = listRef.current.children[activeIndex]

    if (item instanceof HTMLElement) item.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const isOpen = suggestions.length > 0

  const acceptSuggestion = useCallback(
    (index: number) => {
      if (index < 0 || index >= suggestions.length || !inputRef.current) return
      const suggestion = suggestions[index]
      const el = inputRef.current
      const insertionCursor = el.selectionStart ?? value.length
      const insertionPrefix = extractFunctionPrefix(value, insertionCursor)

      if (!insertionPrefix) return

      let start = insertionCursor

      while (start > 0 && /[A-Za-z0-9_.]/.test(value[start - 1])) start--
      const insertText = `${suggestion.id}()`

      const newText =
        value.slice(0, start) + insertText + value.slice(insertionCursor)

      const newCursor = start + suggestion.id.length + 1
      setNavigation({
        value,
        cursor: insertionCursor,
        index: -1,
        dismissed: true,
      })
      onInsert({ text: newText, cursor: newCursor })
    },
    [suggestions, inputRef, value, onInsert],
  )

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (suggestions.length === 0) return

      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault()
          setNavigation({
            value,
            cursor,
            index: (activeIndex + 1) % suggestions.length,
            dismissed: false,
          })
          break
        case 'ArrowUp':
          event.preventDefault()
          setNavigation({
            value,
            cursor,
            index: activeIndex <= 0 ? suggestions.length - 1 : activeIndex - 1,
            dismissed: false,
          })
          break
        case 'Tab':
        case 'Enter':
          if (activeIndex >= 0) {
            event.preventDefault()
            acceptSuggestion(activeIndex)
          }

          break
        case 'Escape':
          event.preventDefault()
          setNavigation({ value, cursor, index: -1, dismissed: true })
          break
      }
    },
    [suggestions, activeIndex, acceptSuggestion, value, cursor],
  )

  return {
    isOpen,
    suggestions,
    activeIndex,
    handleKeyDown,
    selectSuggestion: acceptSuggestion,
    listRef,
  }
}

export function FunctionAutocompleteDropdown({
  suggestions,
  activeIndex,
  listRef,
  onSelect,
}: {
  suggestions: FunctionSuggestion[]
  activeIndex: number
  listRef: React.RefObject<HTMLDivElement | null>
  onSelect: (index: number) => void
}) {
  if (suggestions.length === 0) return null

  return (
    <Card
      render={<div ref={listRef} />}
      padding="none"

      role="listbox"
      className="absolute z-50 mt-1 max-h-64 w-72 animate-dialog-in overflow-auto origin-top-left bg-popover p-1 text-popover-foreground shadow-overlay"
    >
      {suggestions.map((s, i) => (
        <button
          key={s.id}
          type="button"
          role="option"
          aria-selected={i === activeIndex}
          onMouseDown={(e) => {
            e.preventDefault()
            onSelect(i)
          }}
          className={`flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-caption transition-colors ${
            i === activeIndex
              ? 'bg-accent text-accent-foreground'
              : 'hover:bg-accent/50'
          }`}
        >
          <span className="font-mono font-medium">{s.id}</span>
          <span className="text-fg-muted">{s.description}</span>
        </button>
      ))}
    </Card>
  )
}
