export type HmacKeyUse = 'sign' | 'verify'

const keys = new Map<string, Promise<CryptoKey>>()

export function hmacKey(secret: string, use: HmacKeyUse): Promise<CryptoKey> {
  const cacheKey = `${use}\u0000${secret}`
  let key = keys.get(cacheKey)

  if (!key) {
    key = crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      [use],
    )
    const pending = key

    pending.catch(() => {
      if (keys.get(cacheKey) === pending) keys.delete(cacheKey)
    })
    keys.set(cacheKey, pending)
  }

  return key
}
