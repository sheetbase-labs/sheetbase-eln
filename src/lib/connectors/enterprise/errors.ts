export class ConnectorExecutionError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ConnectorExecutionError'
    this.code = code
  }
}

export function boundedErrorMessage(cause: unknown): string {
  if (cause instanceof ConnectorExecutionError) return cause.message

  if (cause instanceof Error) {
    return cause.message.split('\n')[0].slice(0, 500)
  }

  return 'The connector operation failed.'
}

/** What a person sees when a source holds more rows than one import takes. Nothing is cut off. */
export function rowLimitMessage(limit: number): string {
  return `The source has more than ${limit.toLocaleString()} rows and one import takes up to that many, so nothing was imported. Point the connector at a view or table with fewer rows, or split the source.`
}
