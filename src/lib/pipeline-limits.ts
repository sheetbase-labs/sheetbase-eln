export const INPUT_ROW_LIMIT = 100_000

export const INPUT_FIELD_LIMIT = 256

export const RESULT_CELL_LIMIT = 1_000_000

export const EXECUTION_TIMEOUT_SECONDS = 60

export const PAYLOAD_BYTE_LIMIT = 32 * 1024 * 1024

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}
