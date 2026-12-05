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
