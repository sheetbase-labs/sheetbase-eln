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

export function conclusionVerdictOf<Value>(value: Value): ConclusionVerdict {
  return (
    CONCLUSION_VERDICTS.find((verdict) => verdict === value) ?? 'inconclusive'
  )
}

export const EMPTY_CONCLUSION_PAYLOAD = {
  text: '',
  verdict: 'inconclusive',
  basis: '',
} as const
