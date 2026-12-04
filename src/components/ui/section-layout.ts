import { createContext } from 'react'

export type SectionLayoutMode = 'stack' | 'settings' | 'nested'

export const SectionLayoutContext = createContext<SectionLayoutMode>('stack')
