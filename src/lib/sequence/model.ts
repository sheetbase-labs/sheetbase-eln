export type MoleculeType = 'dna' | 'rna' | 'protein'

export type Topology = 'linear' | 'circular'

export interface FeaturePart {
  start: number
  end: number
}

export interface SequenceFeature {
  id: number

  type: string

  label: string
  strand: 1 | -1
  parts: FeaturePart[]

  start: number
  end: number
  qualifiers: Record<string, string>
}

export interface ParsedSequence {
  name: string
  description: string
  organism: string | null
  molecule: MoleculeType
  topology: Topology
  length: number
  residues: string
  features: SequenceFeature[]
}

export interface SequenceSummary {
  name: string
  molecule: MoleculeType
  topology: Topology
  length: number
  featureCount: number

  gc: number | null
}

export class SequenceParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SequenceParseError'
  }
}

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}
