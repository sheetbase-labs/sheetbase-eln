export const CONCLUSION_VERDICTS = [
  'supported',
  'not_supported',
  'inconclusive',
] as const

export type ConclusionVerdict = (typeof CONCLUSION_VERDICTS)[number]

export const CONCLUSION_VERDICT_LABELS: Record<ConclusionVerdict, string> = {
  supported: 'Supported',
  not_supported: 'Not supported',
  inconclusive: 'Inconclusive',
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- The verdict arrives from a stored block payload or a select value; anything that is not a known verdict falls back to inconclusive rather than throwing.
export function conclusionVerdictOf(value: unknown): ConclusionVerdict {
  return (
    CONCLUSION_VERDICTS.find((verdict) => verdict === value) ?? 'inconclusive'
  )
}

export const EMPTY_CONCLUSION_PAYLOAD = {
  text: '',
  verdict: 'inconclusive',
  basis: '',
} as const
