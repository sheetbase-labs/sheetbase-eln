/**
 * Keys for rows typed into a sheet. A sheet keeps its own rows as a JSON object
 * keyed by row key, and the database hands that object back sorted by key, so
 * the key is what decides the order the rows show in. A random key scrambles a
 * pasted block. A time-ordered key (UUID version 7, with a counter so keys made
 * in the same millisecond still ascend) keeps rows in the order they were made.
 */
let lastMs = 0
let counter = 0

export function newSheetRowKey(now: number = Date.now()): string {
  if (now > lastMs) {
    lastMs = now
    counter = 0
  } else {
    // The clock stood still or went back: keep climbing from the last key.
    counter += 1
  }

  const ms = lastMs.toString(16).padStart(12, '0')
  const random = new Uint8Array(8)
  crypto.getRandomValues(random)
  const hex = [...random].map((byte) => byte.toString(16).padStart(2, '0'))

  // 12 bits of counter sit in the version-7 "rand_a" field, so the key sorts by
  // time first, then by the order it was made in.
  const rand = Math.min(counter, 0xfff).toString(16).padStart(3, '0')

  const variant = (8 + (Number.parseInt(hex[0], 16) % 4)).toString(16)

  return [
    ms.slice(0, 8),
    ms.slice(8),
    `7${rand}`,
    `${variant}${hex[0].slice(1)}${hex[1]}`,
    hex.slice(2, 8).join(''),
  ].join('-')
}
