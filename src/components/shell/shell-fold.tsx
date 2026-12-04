import { createContext, useContext, useEffect } from 'react'

export const ShellFoldContext = createContext<(fold: boolean) => void>(
  () => undefined,
)

export function useFoldNavigation(active = true) {
  const setFold = useContext(ShellFoldContext)

  useEffect(() => {
    if (!active) return
    setFold(true)

    return () => setFold(false)
  }, [active, setFold])
}
