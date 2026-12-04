import { parse, stringify } from 'yaml'
import { z } from 'zod'

export type OdcsValue =
  string | number | boolean | null | OdcsValue[] | { [key: string]: OdcsValue }

export type OdcsDocument = Record<string, OdcsValue>

const odcsValueSchema: z.ZodType<OdcsValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(odcsValueSchema),
    z.record(z.string(), odcsValueSchema),
  ]),
)

const odcsDocumentSchema: z.ZodType<OdcsDocument> = z.record(
  z.string(),
  odcsValueSchema,
)

type OdcsYamlInput = Parameters<typeof stringify>[0]

export function odcsToYaml(document: OdcsYamlInput): string {
  return stringify(document, { lineWidth: 100 })
}

export function parseOdcs(text: string): OdcsDocument {
  let parsed: unknown

  try {
    parsed = parse(text)
  } catch {
    throw new Error('The file is not valid YAML or JSON.')
  }

  const document = odcsDocumentSchema.safeParse(parsed)

  if (!document.success) {
    throw new Error('The file is not a data contract.')
  }

  return document.data
}

export function odcsFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return `${slug || 'data-contract'}.odcs.yaml`
}
