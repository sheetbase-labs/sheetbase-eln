import { createContext } from 'react'
import type { ComponentType } from 'react'

import type { SheetbaseGridProps } from './sheetbase-grid'

export type TableClientGrid = ComponentType<SheetbaseGridProps>

export const SheetGridRendererContext = createContext<TableClientGrid | null>(
  null,
)
