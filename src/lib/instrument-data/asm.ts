import { z } from 'zod'

type AsmJsonObject = Record<string, z.core.util.JSONType>

export interface ConverterVendor {
  key: string

  name: string

  technique: string

  extensions: string

  releaseState: string
}

export interface AsmCapture {
  document: AsmJsonObject
  technique: string
  manifest: string
  vendor: string
  converter: string
  converterVersion: string

  imageDigest: string
  measurements: number
  device: AsmJsonObject
}

export interface InstrumentRunDocument {
  id: string
  runId: string
  technique: string | null
  manifest: string | null
  vendor: string | null
  converter: string
  converterVersion: string | null
  imageDigest: string | null
  measurements: number
  device: AsmJsonObject
  createdAt: string
}

export const ASM_DOCUMENT_BYTE_LIMIT = 16 * 1024 * 1024

export function deviceLabel(device: AsmJsonObject): string {
  const text = (key: string) => {
    const value = z.string().safeParse(device[key])

    return value.success && value.data !== '' && value.data !== 'N/A'
      ? value.data
      : ''
  }

  const parts = [
    text('product manufacturer') || text('brand name'),
    text('model number'),
  ].filter(Boolean)

  return parts.join(' ')
}

export function asmFileName(fileName: string): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'instrument-data'

  return `${base}.asm.json`
}

export type ConverterSignature = {
  converter: { kind: 'allotropy'; vendor: string }
}

export function converterSignature(vendor: string): ConverterSignature {
  return { converter: { kind: 'allotropy', vendor } }
}

const converterVendorSchema = z.object({
  vendor: z.string().regex(/^[A-Z0-9_]{2,80}$/),
})

export function converterTarget(
  signature: AsmJsonObject,
): { vendor: string } | null {
  const converter = converterVendorSchema.safeParse(signature['converter'])

  return converter.success ? { vendor: converter.data.vendor } : null
}
