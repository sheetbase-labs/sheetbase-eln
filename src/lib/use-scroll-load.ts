const NEAR_END_PX = 320

export function useScrollLoad({
  hasMore,
  loading,
  failed = false,
  onLoad,
}: {
  hasMore: boolean
  loading: boolean
  failed?: boolean
  onLoad: () => void
}) {
  return (event: React.UIEvent<HTMLElement>) => {
    if (!hasMore || loading || failed) return

    const el = event.target instanceof HTMLElement ? event.target : null

    if (!el) return

    if (el.scrollHeight - el.scrollTop - el.clientHeight > NEAR_END_PX) return
    onLoad()
  }
}
