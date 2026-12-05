const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹'

const superscript = (n: number) =>
  String(n)
    .split('')
    .map((ch) => (ch === '-' ? '⁻' : (SUPERSCRIPT_DIGITS[Number(ch)] ?? ch)))
    .join('')

export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return ''

  if (value === 0) return '0'
  const abs = Math.abs(value)

  if (abs >= 1e6 || abs < 1e-3) {
    const exponent = Math.floor(Math.log10(abs))
    const mantissa = Number((value / 10 ** exponent).toPrecision(3))

    if (Math.abs(mantissa) >= 10)
      return `${Number((mantissa / 10).toPrecision(3))} × 10${superscript(exponent + 1)}`

    return `${mantissa} × 10${superscript(exponent)}`
  }

  return String(Number(value.toPrecision(3)))
}
