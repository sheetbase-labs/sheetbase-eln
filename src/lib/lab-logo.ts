export function labLogoUrl(version: string): string {
  return `/api/workspace-logo?v=${encodeURIComponent(version)}`
}
