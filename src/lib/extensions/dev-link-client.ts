import { z } from 'zod'

export const devLinkSchema = z.object({
  link: z.object({
    enabled: z.boolean(),
    expiresAt: z.string().nullable(),
    enabledAt: z.string().nullable().optional(),
  }),
  switchedOff: z.number().optional(),
  available: z.boolean().optional(),
})

export type DevLinkAnswer = z.infer<typeof devLinkSchema>

export const devLinkQueryKey = ['plugins', 'dev-link'] as const

async function call(init?: RequestInit): Promise<DevLinkAnswer> {
  const response = await fetch('/api/plugins/dev-link', {
    ...init,
    headers: { 'content-type': 'application/json' },
  })

  if (!response.ok) throw new Error(`dev link ${response.status}`)

  return devLinkSchema.parse(await response.json())
}

export const getDevLink = () => call()

export const setDevLink = (
  input: { enabled: false } | { enabled: true; hours: number },
) => call({ method: 'POST', body: JSON.stringify(input) })
