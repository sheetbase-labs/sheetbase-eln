export const COMMON_CURRENCIES = [
  'GBP',
  'EUR',
  'USD',
  'CHF',
  'CAD',
  'AUD',
  'JPY',
  'SEK',
  'NOK',
  'DKK',
] as const

const STORAGE_KEY = 'sheetbase.currency'

export function isCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value)
}

export function lastCurrency(): string {
  try {
    const stored = globalThis.localStorage.getItem(STORAGE_KEY)

    if (stored && isCurrencyCode(stored)) return stored
  } catch {
    // Storage can be blocked; the default is fine.
  }

  return 'GBP'
}

export function rememberCurrency(code: string): void {
  if (!isCurrencyCode(code)) return

  try {
    globalThis.localStorage.setItem(STORAGE_KEY, code)
  } catch {
    // Not remembered; nothing is lost.
  }
}

export function currencyOptions(current: string): string[] {
  return COMMON_CURRENCIES.some((code) => code === current)
    ? [...COMMON_CURRENCIES]
    : [current, ...COMMON_CURRENCIES]
}
