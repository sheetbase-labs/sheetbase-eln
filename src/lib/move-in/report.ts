import { t } from '#/copy'
import type { LabMove } from './client'
import type { FileKind, MoveKind } from './kinds'

export const kindLabel = (kind: MoveKind | FileKind) =>
  t(`moveIn.files.kind.${kind}`)

export function kindName(kind: string): string {
  switch (kind) {
    case 'people':
      return t('moveIn.run.kinds.people')
    case 'storage':
      return t('moveIn.run.kinds.storage')
    case 'projects':
      return t('moveIn.run.kinds.projects')
    case 'registry':
      return t('moveIn.run.kinds.registry')
    case 'samples':
      return t('moveIn.run.kinds.samples')
    case 'materials':
      return t('moveIn.run.kinds.materials')
    case 'notebooks':
      return t('moveIn.run.kinds.notebooks')
    case 'datafiles':
      return t('moveIn.run.kinds.datafiles')
    default:
      return kind
  }
}

export function took(move: LabMove): string | null {
  if (!move.startedAt || !move.finishedAt) return null

  const seconds = Math.max(
    1,
    Math.round(
      (Date.parse(move.finishedAt) - Date.parse(move.startedAt)) / 1000,
    ),
  )

  return seconds < 90
    ? t('moveIn.done.seconds', { count: seconds })
    : t('moveIn.done.minutes', { count: Math.round(seconds / 60) })
}

export function reportText(move: LabMove): string {
  const lines = [
    `${t('moveIn.title')}: ${move.source}`,
    ...move.counts.map(
      (c) => `${kindName(c.kind)}: ${c.done} / ${c.total} (${c.failed} failed)`,
    ),
    '',
    ...move.failed.map(
      (f) =>
        `${kindName(f.kind)}\t${f.row ?? ''}\t${f.oldId ?? ''}\t${f.name ?? ''}\t${f.error ?? ''}`,
    ),
  ]

  return lines.join('\n')
}
