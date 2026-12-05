import { t } from '#/copy'

type Loose = (key: string, values?: Record<string, string | number>) => string

export function words(prefix = ''): Loose {
  // SAFETY: `t` takes typed keys; every key built here is one of this feature's own.
  const loose = t as Loose

  return (key, values) =>
    loose(`features.pipelineSimple.${prefix ? `${prefix}.` : ''}${key}`, values)
}
