export class ConnectorExecutionError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ConnectorExecutionError'
    this.code = code
  }
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- JavaScript rejection reasons are untrusted; only recognized Error instances supply text.
export function boundedErrorMessage(error: unknown): string {
  if (error instanceof ConnectorExecutionError) return error.message

  if (error instanceof Error) {
    return error.message.split('\n')[0].slice(0, 500)
  }

  return 'The connector operation failed.'
}
