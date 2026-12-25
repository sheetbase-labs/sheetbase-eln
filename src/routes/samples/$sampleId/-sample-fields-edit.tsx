import { createContext, useContext, useMemo, useState } from 'react'

interface SampleFieldsEdit {
  open: boolean
  setOpen: (open: boolean) => void
  editable: boolean
  setEditable: (editable: boolean) => void
}

const SampleFieldsEditContext = createContext<SampleFieldsEdit | null>(null)

/**
 * The lab's own fields show in the body and are edited from the Edit button in
 * the side panel. This carries the one state between the two.
 */
export function SampleFieldsEditProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [editable, setEditable] = useState(false)

  const value = useMemo(
    () => ({ open, setOpen, editable, setEditable }),
    [open, editable],
  )

  return (
    <SampleFieldsEditContext.Provider value={value}>
      {children}
    </SampleFieldsEditContext.Provider>
  )
}

export function useSampleFieldsEdit(): SampleFieldsEdit {
  const value = useContext(SampleFieldsEditContext)

  if (!value) throw new Error('SampleFieldsEditProvider is missing')

  return value
}
