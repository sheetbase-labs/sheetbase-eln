import { Fragment } from 'react'
import { ObjectLink } from '#/components/ui/object-link'
import { splitRefs, useRecordRef } from '#/lib/record-refs'

function Ref({ identifier }: { identifier: string }) {
  const kind = useRecordRef(identifier)

  if (!kind) return <>{identifier}</>

  return <ObjectLink kind={kind} identifier={identifier} />
}

export function LinkedText({ text }: { text: string }) {
  const counts = new Map<string, number>()

  return (
    <>
      {splitRefs(text).map((part) => {
        const base = `${part.ref ? 'ref' : 'text'}:${part.text}`
        const occurrence = counts.get(base) ?? 0

        counts.set(base, occurrence + 1)
        const key = `${base}:${occurrence}`

        return part.ref ? (
          <Ref key={key} identifier={part.text} />
        ) : (
          <Fragment key={key}>{part.text}</Fragment>
        )
      })}
    </>
  )
}
