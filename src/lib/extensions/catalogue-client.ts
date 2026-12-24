import { z } from 'zod'

const entrySchema = z.object({
  entry: z.string(),
  source: z.enum(['included', 'example']),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  permissions: z.array(z.string()),
  adds: z.array(
    z.object({
      point: z.string(),
      items: z.array(z.object({ id: z.string() })),
    }),
  ),
  trust: z.discriminatedUnion('state', [
    z.object({ state: z.literal('unsigned') }),
    z.object({ state: z.literal('verified'), signer: z.string() }),
    z.object({ state: z.literal('refused'), message: z.string() }),
  ]),
  installed: z.object({ version: z.string(), status: z.string() }).nullable(),
})

export type CatalogueEntryView = z.infer<typeof entrySchema>

export const pluginCatalogueQueryKey = ['plugin-catalogue'] as const

export async function loadCatalogue(): Promise<CatalogueEntryView[]> {
  const response = await fetch('/api/plugins/catalogue')

  if (!response.ok) throw new Error('catalogue')

  return z
    .object({ plugins: z.array(entrySchema) })
    .parse(await response.json()).plugins
}
