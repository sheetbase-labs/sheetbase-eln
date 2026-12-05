const MAX_ENTRIES = 500

const formatters = new Map<string, Intl.DateTimeFormat>()

export function dateTimeFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions = {},
): Intl.DateTimeFormat {
  const key = `${locale}\u0000${JSON.stringify(options)}`
  let formatter = formatters.get(key)

  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)

    if (formatters.size >= MAX_ENTRIES) formatters.clear()
    formatters.set(key, formatter)
  }

  return formatter
}
