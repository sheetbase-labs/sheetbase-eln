const KNOWN: ReadonlyMap<string, string> = new Map([
  ['qpcr', 'qPCR'],
  ['hplc', 'HPLC'],
  ['lcms', 'LC-MS'],
  ['plate_reader', 'Plate reader'],
  ['ph_meter', 'pH meter'],
])

export function instrumentTypeLabel(type: string): string {
  const known = KNOWN.get(type.toLowerCase())

  if (known) return known
  const words = type.replace(/[_-]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : type
}

export function instrumentTypeOrNothing(type: string): string {
  return type.toLowerCase() === 'other' ? '' : instrumentTypeLabel(type)
}
