import { formatScientific } from './format-numbers'

export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return ''

  if (value === 0) return '0'
  const abs = Math.abs(value)

  if (abs >= 1e6 || abs < 1e-3) return formatScientific(value)

  return String(Number(value.toPrecision(3)))
}
