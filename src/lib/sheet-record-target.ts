export function sheetRecordTargetModelKey(
  configuration:
    | {
        columns: Array<{
          field: {
            relationship?: {
              target?: { kind?: string; modelKey?: string }
            } | null
          }
        }>
      }
    | null
    | undefined,
): string | null {
  if (!configuration) return null

  for (const column of configuration.columns) {
    const target = column.field.relationship?.target

    if (target?.kind === 'model' && target.modelKey) return target.modelKey
  }

  return null
}
