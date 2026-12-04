export function bookInstrumentLink(experimentId: string) {
  return {
    to: '/schedule' as const,
    search: {
      experiment: experimentId,
      returnTo: `/experiments/${encodeURIComponent(experimentId)}`,
    },
  }
}
