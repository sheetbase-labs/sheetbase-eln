import { t } from '#/copy'

const SEPARATOR = ' / '

export function shortLocation(path: string, keep = 3): string {
  const places = path.split(SEPARATOR)

  return places.length <= keep
    ? path
    : t('common.locationTail', { tail: places.slice(-keep).join(SEPARATOR) })
}
