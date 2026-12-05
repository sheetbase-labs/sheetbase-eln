export function soleProjectId(
  projectIds: readonly string[],
): string | undefined {
  return projectIds.length === 1 ? projectIds[0] : undefined
}
