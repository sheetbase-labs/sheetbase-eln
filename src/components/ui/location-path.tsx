import { shortLocation } from './location-text'

export { shortLocation } from './location-text'

export function LocationPath({
  path,
  keep = 3,
}: {
  path: string

  keep?: number
}) {
  const short = shortLocation(path, keep)

  if (short === path) return <>{path}</>

  return (
    <span title={path} className="whitespace-nowrap">
      <span className="sr-only">{path}</span>
      <span aria-hidden="true">{short}</span>
    </span>
  )
}
