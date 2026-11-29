/**
 * The page shown before the workspace session mounts is replaced by the
 * session's own copy of it, so anything typed or ticked in it would be lost.
 * It is inert until then, which holds a click or a keystroke back by a moment
 * instead of dropping it. The wrapper adds no box of its own.
 */
export function PreMountPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="contents" inert>
      {children}
    </div>
  )
}
