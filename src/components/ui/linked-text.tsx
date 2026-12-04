import { ObjectLink } from '#/components/ui/object-link'
import { splitRefs, useRecordRef } from '#/lib/record-refs'

function Ref({ identifier }: { identifier: string }) {
  const kind = useRecordRef(identifier)

  if (!kind) return <>{identifier}</>

  return <ObjectLink kind={kind} identifier={identifier} />
}

export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {splitRefs(text).map((part, index) =>
        part.ref ? (
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- splitRefs derives the parts from one string in order; the same reference can repeat, so the offset plus text is the only identity.
          <Ref key={`${index}-${part.text}`} identifier={part.text} />
        ) : (
          part.text
        ),
      )}
    </>
  )
}
