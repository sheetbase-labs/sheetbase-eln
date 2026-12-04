export function PreMountPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="contents" inert>
      {children}
    </div>
  )
}
