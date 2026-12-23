import { createContext } from 'react'

/** The workspace whose shared lists a column editor offers. */
export const SharedListWorkspace = createContext<string | null>(null)
