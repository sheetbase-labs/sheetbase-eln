import * as React from 'react'

const expandedFiles = new Set<string>()
const expandedListeners = new Set<() => void>()

export function closeExpandedFiles(): void {
  expandedFiles.clear()

  for (const listener of expandedListeners) listener()
}

export function useExpanded(
  fileRecordId: string,
): [boolean, (open: boolean) => void] {
  const open = React.useSyncExternalStore(
    (listener) => {
      expandedListeners.add(listener)

      return () => expandedListeners.delete(listener)
    },
    () => expandedFiles.has(fileRecordId),
    () => false,
  )

  const set = React.useCallback(
    (next: boolean) => {
      if (next) expandedFiles.add(fileRecordId)
      else expandedFiles.delete(fileRecordId)

      for (const listener of expandedListeners) listener()
    },
    [fileRecordId],
  )

  return [open, set]
}
