/** A count with its thousands separated: 18,240. */
export function formatCount(value: number): string {
  return value.toLocaleString('en-GB')
}
