export function pickActiveMembership<
  T extends { workspaceId: string; suspendedAt: Date | null },
>(memberships: readonly T[], preferredWorkspaceId?: string | null): T | null {
  const live = memberships.filter((item) => !item.suspendedAt)

  return (
    live.find((item) => item.workspaceId === preferredWorkspaceId) ??
    live.at(0) ??
    memberships.at(0) ??
    null
  )
}
