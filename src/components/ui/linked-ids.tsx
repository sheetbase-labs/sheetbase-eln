import { Fragment } from 'react'

import { ObjectLink } from './object-link'

const KINDS = new Map([
  ['EXP', 'experiment'],
  ['DS', 'dataset'],
  ['PRT', 'protocol'],
  ['SMP', 'sample'],
  ['MAT', 'material'],
  ['AN', 'analysis'],
])

/** Text with the record IDs written in it (SMP-2231) turned into links. */
export function linkifyIdentifiers(text: string): React.ReactNode {
  const parts = text.split(/\b((?:EXP|DS|PRT|SMP|MAT|AN)-\d{4,})\b/)
  let offset = 0

  return parts.map((part, index) => {
    const start = offset
    offset += part.length
    const kind = KINDS.get(part.slice(0, part.indexOf('-')))

    return index % 2 === 1 && kind ? (
      <ObjectLink key={`link-${start}`} kind={kind} identifier={part} />
    ) : (
      <Fragment key={`text-${start}`}>{part}</Fragment>
    )
  })
}
