/**
 * Whether a record list reads as a table or as a board. Each list remembers
 * the choice for this person in this browser: a convenience, not data, so a
 * blocked or empty store just means the table.
 */
import { useCallback, useSyncExternalStore } from 'react'

import { Icon } from '#/components/icons'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'

export type ListLayout = 'table' | 'board'

const EVENT = 'sheetbase:list-layout'

const storageKey = (list: string) => `sheetbase.list-layout.${list}`

function read(list: string): ListLayout {
  try {
    return globalThis.localStorage.getItem(storageKey(list)) === 'board'
      ? 'board'
      : 'table'
  } catch {
    return 'table'
  }
}

function subscribe(onChange: () => void): () => void {
  globalThis.addEventListener(EVENT, onChange)
  globalThis.addEventListener('storage', onChange)

  return () => {
    globalThis.removeEventListener(EVENT, onChange)
    globalThis.removeEventListener('storage', onChange)
  }
}

/** The list's layout and the setter that changes and remembers it. */
export function useListLayout(
  list: string,
): [ListLayout, (layout: ListLayout) => void] {
  const layout = useSyncExternalStore(
    subscribe,
    () => read(list),
    (): ListLayout => 'table',
  )

  const set = useCallback(
    (next: ListLayout) => {
      try {
        globalThis.localStorage.setItem(storageKey(list), next)
      } catch {
        // The choice then lasts only until the page is left.
      }

      globalThis.dispatchEvent(new Event(EVENT))
    },
    [list],
  )

  return [layout, set]
}

/** Table | Board, the same control on every record list. */
export function LayoutSwitch({
  value,
  onChange,
}: {
  value: ListLayout
  onChange: (layout: ListLayout) => void
}) {
  return (
    <Tabs
      mode="state"
      variant="segment"
      label={t('features.recordBoard.view.label')}
      value={value}
      onValueChange={(key) => onChange(key === 'board' ? 'board' : 'table')}
      items={[
        {
          key: 'table',
          label: (
            <>
              <Icon name="table" size={13} />
              <span className="max-md:sr-only">
                {t('features.recordBoard.view.table')}
              </span>
            </>
          ),
        },
        {
          key: 'board',
          label: (
            <>
              <Icon name="layoutGrid" size={13} />
              <span className="max-md:sr-only">
                {t('features.recordBoard.view.board')}
              </span>
            </>
          ),
        },
      ]}
    />
  )
}
