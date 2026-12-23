import { t } from '#/copy'
import { recordKindName } from '#/lib/record-kind-names'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import type { CanonicalSheetGridColumn } from '#/lib/canonical-sheet-grid'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'

interface CompositionPart {
  key: string
  kind: 'dataset' | 'link' | 'own' | 'calculation'
  title: string
  detail?: string
  columns: CanonicalSheetGridColumn[]
}

const PART_ICON: Record<CompositionPart['kind'], IconName> = {
  dataset: 'database',
  link: 'link',
  own: 'edit',
  calculation: 'sigma',
}

function linkTarget(column: CanonicalSheetGridColumn): string | null {
  const target = column.field?.relationship?.target

  return column.presentation.kind === 'record-picker' &&
    target?.kind === 'model'
    ? target.modelKey
    : null
}

function partFor(
  column: CanonicalSheetGridColumn,
  mode: 'live' | 'pinned' | null,
): Pick<CompositionPart, 'key' | 'kind' | 'title' | 'detail'> {
  if (column.origin === 'calculation')
    return {
      key: 'calculation',
      kind: 'calculation',
      title: t('notebook.sheetComposition.calculations'),
    }

  if (column.origin === 'bound') {
    const source = column.sourceLabel ?? column.group
    const [name = source, ...rest] = source.split(' · ')

    const state = mode ? t(`notebook.sheetComposition.${mode}`) : null

    return {
      key: `bound:${source}`,
      kind: 'dataset',
      title: [name, state, ...rest].filter(Boolean).join(' · '),
    }
  }

  const modelKey = linkTarget(column)

  if (modelKey)
    return {
      key: `link:${modelKey}`,
      kind: 'link',
      title: t('notebook.sheetComposition.linkedRecords', {
        kind: recordKindName(modelKey),
      }),
      detail: t('notebook.sheetComposition.recordType', {
        kind: recordKindName(modelKey),
      }),
    }

  return {
    key: 'own',
    kind: 'own',
    title: t('notebook.sheetComposition.thisExperiment'),
  }
}

function compositionParts(
  columns: readonly CanonicalSheetGridColumn[],
  mode: 'live' | 'pinned' | null,
): CompositionPart[] {
  const parts: CompositionPart[] = []

  for (const column of columns) {
    const next = partFor(column, mode)
    const part = parts.find((entry) => entry.key === next.key)

    if (part) part.columns.push(column)
    else parts.push({ ...next, columns: [column] })
  }

  return parts
}

export function SheetCompositionPanel({
  columns,
  rowsMatchedOn,
  from,
  mode = null,
  onAddToDataset,
}: {
  columns: readonly CanonicalSheetGridColumn[]

  rowsMatchedOn: readonly string[]

  from: string

  mode?: 'live' | 'pinned' | null

  onAddToDataset?: (columns: readonly CanonicalSheetGridColumn[]) => void
}) {
  const parts = compositionParts(columns, mode)

  return (
    <aside
      aria-label={t('notebook.sheetComposition.ariaLabel')}
      className="tx-side max-md:w-full max-md:flex-none max-md:border-t max-md:border-l-0 @max-3xl/sheet:w-full @max-3xl/sheet:flex-none @max-3xl/sheet:border-t @max-3xl/sheet:border-l-0"
    >
      <div>
        <SectionHeading as="h4" level="small">
          {t('notebook.sheetComposition.title')}
        </SectionHeading>
        <ul className="tx-made">
          {parts.map((part) => (
            <li key={part.key} className={part.kind === 'own' ? 'loc' : ''}>
              {part.kind === 'calculation' ? (
                <span className="fxm">ƒx</span>
              ) : (
                <Icon name={PART_ICON[part.kind]} size={12} />
              )}
              <span>
                <b>{part.title}</b>
                {[part.detail, part.columns.map((c) => c.label).join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
                {part.kind === 'own' && onAddToDataset ? (
                  <button
                    type="button"
                    className="tx-add"
                    onClick={() => onAddToDataset(part.columns)}
                  >
                    <Icon name="database" size={11} />
                    {t('notebook.sheetComposition.addToDataset')}
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <DescriptionList
        labelWidth={72}
        items={[
          [
            t('notebook.sheetComposition.rows'),
            rowsMatchedOn.length > 0
              ? t('notebook.sheetComposition.matchedOn', {
                  columns: rowsMatchedOn.join(', '),
                })
              : t('notebook.sheetComposition.ownRows'),
          ],
          [t('notebook.sheetComposition.from'), from],
        ]}
      />
    </aside>
  )
}

export function SheetBindingCards({
  pinned,
  live,
  reasonRequired,
}: {
  pinned: boolean
  live: boolean
  reasonRequired: boolean
}) {
  return (
    <div className="tx-cards">
      {live || pinned ? (
        <div className="tx-snap">
          <div className="h">
            <Icon name={pinned ? 'lock' : 'database'} size={12} />
            <b>
              {pinned
                ? t('notebook.sheetComposition.pinnedTitle')
                : t('notebook.sheetComposition.liveTitle')}
            </b>
          </div>
          <span>
            {pinned
              ? t('notebook.sheetComposition.pinnedText')
              : t('notebook.sheetComposition.liveText')}
          </span>
        </div>
      ) : null}
      <div className="tx-snap">
        <div className="h">
          <Icon name="edit" size={12} />
          <b>{t('notebook.sheetComposition.reasonTitle')}</b>
        </div>
        <span>
          {reasonRequired
            ? t('notebook.sheetComposition.reasonAsked')
            : t('notebook.sheetComposition.reasonNotAsked')}
        </span>
      </div>
    </div>
  )
}
