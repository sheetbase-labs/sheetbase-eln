import { createContext, useContext } from 'react'

/** Set by `Field` when it shows an error, and read by the control inside it. */
export const FieldInvalid = createContext(false)

/** `aria-invalid` for a control: its own say, or that of the field around it. */
export function useFieldInvalid(): true | undefined {
  return useContext(FieldInvalid) || undefined
}
