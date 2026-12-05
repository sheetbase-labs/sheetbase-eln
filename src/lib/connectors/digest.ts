export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes =
    input instanceof Uint8Array
      ? new Uint8Array(input)
      : new TextEncoder().encode(input)

  const digest = await crypto.subtle.digest('SHA-256', bytes)

  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}
