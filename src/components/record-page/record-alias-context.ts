import { createContext } from 'react'

/** The record whose other names the page keeps, so its side panel shows them. */
export const RecordAliasContext = createContext<string | undefined>(undefined)
