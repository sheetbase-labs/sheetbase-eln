export function seedUrl(raw: string, name: string): URL {
  if (!URL.canParse(raw)) {
    throw new Error(`${name} must be an absolute URL`)
  }

  return new URL(raw)
}
