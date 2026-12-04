import { parseMatchedContext } from '#/lib/search'
import { t } from '#/copy'
import type { ContextSegment, SearchResult } from '#/lib/search'

type ResultText = Pick<SearchResult, 'identifier' | 'recordId'> & {
  title?: string
}

function carriesOwnId(result: ResultText): boolean {
  const identifier = result.identifier.trim()

  return !identifier || identifier === result.recordId
}

export function searchResultLabel(result: ResultText): string | null {
  return carriesOwnId(result) ? null : result.identifier.trim()
}

export function searchResultContext(
  result: ResultText,
  context: string,
): ContextSegment[] {
  const ownIds = [result.recordId, result.identifier].flatMap((id) => {
    const text = id.trim()

    return text ? [text] : []
  })

  const segments = parseMatchedContext(context)
    .map((segment) => {
      let text = segment.text

      for (const id of ownIds) text = text.split(id).join('')

      return text === segment.text
        ? segment
        : { ...segment, text: text.replace(/\s{2,}/g, ' ') }
    })

    .map((segment) => ({
      ...segment,
      text: segment.text.replace(/(?:\s*—\s*){2,}/g, ' — '),
    }))
    .filter((segment) => segment.text.trim() !== '')

  const edges = [...segments]

  if (edges.length) {
    const last = edges.length - 1
    edges[0] = { ...edges[0], text: edges[0].text.replace(/^\s*—\s*/, '') }
    edges[last] = {
      ...edges[last],
      text: edges[last].text.replace(/\s*—\s*$/, ''),
    }
  }

  const trimmed = dropTitleKey(
    dropTitlePrefix(
      edges.filter((segment) => segment.text.trim() !== ''),
      result.title ?? '',
    ),
    result.title ?? '',
  )

  const plain = trimmed.map((segment) => segment.text).join('')

  if (collapse(plain) === collapse(result.title ?? '')) return []

  return trimmed
}

function dropTitleKey(
  segments: ContextSegment[],
  title: string,
): ContextSegment[] {
  const words = title.toLowerCase().match(/[a-z0-9]+/g) ?? []

  if (words.length < 2) return segments
  const plain = segments.map((segment) => segment.text).join('')
  const found = new RegExp(words.join('[-_]'), 'i').exec(plain)

  if (!found) return segments
  const start = found.index
  const end = start + found[0].length
  const kept: ContextSegment[] = []
  let at = 0

  for (const segment of segments) {
    const from = at
    const to = at + segment.text.length
    at = to

    for (const text of [
      segment.text.slice(0, Math.max(0, Math.min(to, start) - from)),
      segment.text.slice(Math.max(0, Math.max(from, end) - from)),
    ]) {
      if (text.trim() !== '') kept.push({ ...segment, text })
    }
  }

  return kept
}

function dropTitlePrefix(
  segments: ContextSegment[],
  title: string,
): ContextSegment[] {
  const words = title.trim()

  if (!words) return segments

  const escaped = words
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')

  const match = segments
    .map((segment) => segment.text)
    .join('')
    .match(new RegExp(`^\\s*${escaped}\\s*—\\s*`, 'i'))

  if (!match) return segments
  let cut = match[0].length
  const rest: ContextSegment[] = []

  for (const segment of segments) {
    if (cut >= segment.text.length) {
      cut -= segment.text.length
      continue
    }

    rest.push(cut ? { ...segment, text: segment.text.slice(cut) } : segment)
    cut = 0
  }

  return rest
}

const collapse = (text: string) =>
  text.replace(/\s+/g, ' ').trim().toLowerCase()

export function searchResultParentLine(
  result: Pick<SearchResult, 'resultType' | 'parentTitle'> &
    Partial<Pick<SearchResult, 'matchedFileName'>>,
): string | null {
  const file = result.matchedFileName?.trim()

  if (file) return t('projects.search.inEmbeddedFile', { file })
  const parent = result.parentTitle.trim()

  if (!parent) return null

  switch (result.resultType) {
    case 'comment':
      return t('projects.search.commentOn', { parent })
    case 'dataset_row':
      return t('projects.search.rowInDataset', { parent })
    case 'sheet_row':
      return t('projects.search.rowInSheet', { parent })
    default:
      return t('projects.search.inParent', { parent })
  }
}
