import { createContext } from 'react'

/** False around a page that stays mounted while another tab is on show, so its Details button leaves the shared header. */
export const InspectorButtonContext = createContext(true)
