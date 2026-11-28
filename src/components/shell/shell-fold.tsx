import { createContext, useContext, useEffect } from 'react'

/**
 * A page that wants the whole width (reading a review, say) asks the shell to
 * show only the icon rail while it is open. The person's own choice about the
 * sidebar is left alone and returns when the page goes.
 */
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
