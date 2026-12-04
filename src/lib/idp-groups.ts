import { z } from 'zod'

export const DEFAULT_GROUPS_CLAIM = 'groups'

const HOLD_MS = 2 * 60 * 1000

const held = new Map<string, { groups: string[]; until: number }>()

const profileClaimsSchema = z.record(z.string(), z.unknown())

const groupsClaimSchema = z.union([
  z.array(z.unknown()),
  z.string().transform((text) => text.split(',')),
])

export function groupsFromProfile(
  profile: z.infer<typeof profileClaimsSchema>,
  claim: string = DEFAULT_GROUPS_CLAIM,
): string[] | null {
  const value = profile[claim]

  if (value === undefined || value === null) return null

  const groups: string[] = []

  for (const entry of groupsClaimSchema.safeParse(value).data ?? []) {
    const text = z.string().safeParse(entry).data?.trim()

    if (text) groups.push(text)
  }

  return groups
}

export function holdGroups(
  email: string,
  groups: string[],
  at: number = Date.now(),
): void {
  for (const [key, entry] of held) if (entry.until < at) held.delete(key)
  held.set(email.toLowerCase(), { groups, until: at + HOLD_MS })
}

export function takeGroups(
  email: string,
  at: number = Date.now(),
): string[] | null {
  const key = email.toLowerCase()
  const entry = held.get(key)
  held.delete(key)

  return entry && entry.until >= at ? entry.groups : null
}
