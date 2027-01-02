import { queryOptions } from '@tanstack/react-query'

import {
  fetchSheetInstance,
  sheetInstanceDataClient,
} from './sheet-instance-data'
import type { SheetInstance } from './sheet-instance-data'

/**
 * Reads one sheet. A read that started before a save can answer after it, with
 * the sheet as it was. The newer copy is kept, so a saved value never leaves
 * the screen.
 */
export const sheetInstanceQuery = (instanceId: string) =>
  queryOptions({
    queryKey: ['sheet-instance', instanceId],
    queryFn: async ({ client, queryKey }) => {
      const read = await fetchSheetInstance(instanceId, sheetInstanceDataClient)
      const held = client.getQueryData<SheetInstance | null>(queryKey)

      return read && held && held.revision > read.revision ? held : read
    },
  })
