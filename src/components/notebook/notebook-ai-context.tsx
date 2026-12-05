import { createContext, useContext } from 'react'

import type { NotebookBlock } from '#/lib/notebook-data'

export interface NotebookAiContextValue {
  recordId: string
  title: string
  deepLink: string
  blocks: NotebookBlock[]
}

const NotebookAiContext = createContext<NotebookAiContextValue | null>(null)

export const NotebookAiProvider = NotebookAiContext.Provider

export function useNotebookAiContext(): NotebookAiContextValue | null {
  return useContext(NotebookAiContext)
}
