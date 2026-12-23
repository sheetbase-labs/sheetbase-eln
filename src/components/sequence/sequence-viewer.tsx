import { Slider } from '#/components/ui/slider'
import { useId, useMemo, useState } from 'react'

import { Button } from '#/components/ui/button'
import { copyText } from '#/components/ui/copy-button'
import { Select } from '#/components/ui/select'
import { Spinner } from '#/components/ui/spinner'
import { Tabs } from '#/components/ui/tabs'
import { TableBox } from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { downloadTextFile } from '#/lib/download'
import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { featureResidues, gcPercent, translate } from '#/lib/sequence'
import type { ParsedSequence, SequenceFeature } from '#/lib/sequence'
import { featureColour, featureLength, formatBases } from './geometry'
import { CircularMap, LinearMap } from './sequence-map'
import { useSequenceFile } from './use-sequence-file'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'

type View = 'circular' | 'linear'

const READABLE_BASES = 400

function positionLabel(f: SequenceFeature): string {
  return f.start > f.end
    ? `${formatBases(f.start)}..${formatBases(f.end)} (${t('sequences.viewer.origin')})`
    : `${formatBases(f.start)}..${formatBases(f.end)}`
}

function fastaOf(seq: ParsedSequence): string {
  const lines = seq.residues.match(/.{1,70}/g) ?? []

  return `>${seq.name}${seq.description ? ` ${seq.description}` : ''}\n${lines.join('\n')}\n`
}

export function SequenceFileViewer({
  fileRecordId,
  className,
}: {
  fileRecordId: string
  className?: string
}) {
  const query = useSequenceFile(fileRecordId)

  if (query.isPending)
    return (
      <p className="flex items-center gap-2 text-label text-fg-muted">
        <Spinner size={14} />
        {t('sequences.viewer.loading')}
      </p>
    )

  if (query.isError)
    return (
      <p role="alert" className="text-label text-danger">
        {t('sequences.viewer.failed', { message: query.error.message })}
      </p>
    )

  return <SequenceViewer sequences={query.data} className={className} />
}

export function SequenceViewer({
  sequences,
  className,
}: {
  sequences: readonly ParsedSequence[]
  className?: string
}) {
  const [index, setIndex] = useState(0)
  const seq = sequences[Math.min(index, sequences.length - 1)]
  const counts = new Map<string, number>()

  return (
    <SequencePane
      key={index}
      seq={seq}
      picker={
        sequences.length > 1 ? (
          <Select
            size="sm"
            aria-label={t('sequences.viewer.record')}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {sequences.map((s, i) => {
              const base = `${s.name}:${s.molecule}:${s.topology}:${s.length}`
              const occurrence = counts.get(base) ?? 0

              counts.set(base, occurrence + 1)

              return (
                <option key={`${base}:${occurrence}`} value={i}>
                  {s.name}
                </option>
              )
            })}
          </Select>
        ) : null
      }
      className={className}
    />
  )
}

function SequencePane({
  seq,
  picker,
  className,
}: {
  seq: ParsedSequence
  picker: React.ReactNode
  className?: string
}) {
  const canRing = seq.molecule !== 'protein' && seq.topology === 'circular'
  const [view, setView] = useState<View>(canRing ? 'circular' : 'linear')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(seq.length)
  const selected = seq.features.find((f) => f.id === selectedId) ?? null
  const span = to - from + 1

  const select = (id: number | null) => {
    setSelectedId(id)
    const f = seq.features.find((x) => x.id === id)

    if (
      f &&
      view === 'linear' &&
      f.start <= f.end &&
      (f.end < from || f.start > to)
    ) {
      const half = Math.floor(span / 2)
      const mid = Math.round((f.start + f.end) / 2)
      const start = Math.max(1, Math.min(seq.length - span + 1, mid - half))
      setFrom(start)
      setTo(start + span - 1)
    }
  }

  const zoom = (factor: number) => {
    const mid = (from + to) / 2
    const next = Math.min(seq.length, Math.max(20, Math.round(span * factor)))

    const start = Math.max(
      1,
      Math.min(seq.length - next + 1, Math.round(mid - next / 2)),
    )

    setFrom(start)
    setTo(Math.min(seq.length, start + next - 1))
  }

  const move = (start: number) => {
    const s = Math.max(1, Math.min(seq.length - span + 1, start))
    setFrom(s)
    setTo(s + span - 1)
  }

  const gc = seq.molecule === 'protein' ? null : gcPercent(seq.residues)

  const facts = [
    t(`sequences.summary.${seq.molecule}`),
    t(`sequences.summary.${seq.topology}`),
    t(`sequences.summary.length.${seq.molecule}`, { count: seq.length }),
    t('sequences.summary.features', { count: seq.features.length }),
    gc === null ? null : t('sequences.summary.gc', { value: gc }),
  ].filter((x): x is string => x !== null)

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {picker}
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-body font-medium text-fg">
            {seq.name}
          </span>
          <span className="num text-label text-fg-muted">
            {facts.join(' · ')}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canRing ? (
            <Tabs
              mode="state"
              variant="segment"
              label={t('sequences.viewer.view')}
              value={view}
              onValueChange={(next) => {
                if (next === 'circular' || next === 'linear') setView(next)
              }}
              items={[
                { key: 'circular', label: t('sequences.viewer.circular') },
                { key: 'linear', label: t('sequences.viewer.linear') },
              ]}
            />
          ) : null}
          <Button
            size="sm"
            icon="copy"
            onClick={() =>
              void copyText(seq.residues, {
                copiedMessage: t('sequences.viewer.copied'),
              })
            }
          >
            {t('sequences.viewer.copySequence')}
          </Button>
          <Button
            size="sm"
            icon="download"
            onClick={() =>
              downloadTextFile(
                `${seq.name}.fasta`,
                fastaOf(seq),
                'text/x-fasta',
              )
            }
          >
            {t('sequences.viewer.downloadFasta')}
          </Button>
        </div>
      </div>
      {seq.description || seq.organism ? (
        <p className="text-label text-fg-muted">
          {[seq.description, seq.organism].filter(Boolean).join(' · ')}
        </p>
      ) : null}

      <Card>
        {view === 'circular' ? (
          <div className="flex justify-center">
            <CircularMap
              sequence={seq}
              selectedId={selectedId}
              onSelect={select}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <LinearMap
              sequence={seq}
              selectedId={selectedId}
              onSelect={select}
              from={from}
              to={to}
            />
            <RangeControls
              length={seq.length}
              from={from}
              to={to}
              span={span}
              onZoom={zoom}
              onMove={move}
              onReset={() => {
                setFrom(1)
                setTo(seq.length)
              }}
            />
          </div>
        )}
      </Card>

      {selected ? (
        <FeatureDetail
          seq={seq}
          feature={selected}
          onClear={() => select(null)}
        />
      ) : null}

      {view === 'linear' ? (
        <Bases seq={seq} from={from} to={to} selectedId={selectedId} />
      ) : null}

      <FeatureTable seq={seq} selectedId={selectedId} onSelect={select} />
    </div>
  )
}

function FeatureTable({
  seq,
  selectedId,
  onSelect,
}: {
  seq: ParsedSequence
  selectedId: number | null
  onSelect: (id: number | null) => void
}) {
  if (seq.features.length === 0)
    return (
      <p className="text-label text-fg-muted">
        {t('sequences.viewer.noFeatures')}
      </p>
    )
  const sorted = [...seq.features].sort((a, b) => a.start - b.start)

  const columns: RegistryColumn<(typeof sorted)[number]>[] = [
    {
      id: 'name',
      header: t('sequences.viewer.columns.name'),
      accessorFn: (f) => f.label,
      cell: ({ row }) => {
        const f = row.original

        return (
          <button
            type="button"
            className="flex items-center gap-2 text-left text-fg hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            aria-pressed={f.id === selectedId}
            onClick={(event) => {
              event.stopPropagation()
              onSelect(f.id === selectedId ? null : f.id)
            }}
          >
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: featureColour(f.type) }}
            />
            <span className="max-w-64 truncate">{f.label}</span>
          </button>
        )
      },
    },
    {
      id: 'type',
      header: t('sequences.viewer.columns.type'),
      accessorFn: (f) => f.type,
      cell: ({ row }) => (
        <span className="text-fg-muted">{row.original.type}</span>
      ),
    },
    {
      id: 'position',
      header: t('sequences.viewer.columns.position'),
      accessorFn: (f) => f.start,
      cell: ({ row }) => (
        <span className="text-fg-muted">{positionLabel(row.original)}</span>
      ),
    },
    {
      id: 'length',
      header: t('sequences.viewer.columns.length'),
      accessorFn: (f) => featureLength(f, seq.length),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {formatBases(featureLength(row.original, seq.length))}
        </span>
      ),
      ...rightAligned<(typeof sorted)[number]>(),
    },
    {
      id: 'strand',
      header: t('sequences.viewer.columns.strand'),
      accessorFn: (f) => f.strand,
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.strand === 1
            ? t('sequences.viewer.strandForward')
            : t('sequences.viewer.strandReverse')}
        </span>
      ),
    },
  ]

  return (
    <TableBox>
      <RegistryGrid
        label={t('sequences.viewer.features')}
        rows={sorted}
        columns={columns}
        getRowId={(f) => String(f.id)}
        rowSelection={selectedId === null ? {} : { [selectedId]: true }}
        onRowClick={(f) => onSelect(f.id === selectedId ? null : f.id)}
      />
    </TableBox>
  )
}

const HIDDEN_QUALIFIERS = new Set(['translation', 'label'])

function FeatureDetail({
  seq,
  feature,
  onClear,
}: {
  seq: ParsedSequence
  feature: SequenceFeature
  onClear: () => void
}) {
  const residues = useMemo(
    () => featureResidues(seq.residues, feature.parts, feature.strand),
    [seq, feature],
  )

  const protein = useMemo(
    () =>
      feature.type === 'CDS' && seq.molecule !== 'protein'
        ? feature.qualifiers.translation || translate(residues)
        : null,
    [feature, residues, seq.molecule],
  )

  const qualifiers = Object.entries(feature.qualifiers).filter(
    ([k]) => !HIDDEN_QUALIFIERS.has(k),
  )

  return (
    <Card
      render={<section />}
      aria-label={t('sequences.viewer.selected')}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden
          className="size-3 rounded-sm"
          style={{ background: featureColour(feature.type) }}
        />
        <SectionHeading level="small">{feature.label}</SectionHeading>
        <span className="num text-label text-fg-muted">
          {feature.type} · {positionLabel(feature)} ·{' '}
          {t(`sequences.summary.length.${seq.molecule}`, {
            count: featureLength(feature, seq.length),
          })}
        </span>
        <div className="ml-auto flex gap-2">
          <Button
            size="sm"
            icon="copy"
            onClick={() =>
              void copyText(residues, {
                copiedMessage: t('sequences.viewer.copied'),
              })
            }
          >
            {t('sequences.viewer.copyFeature')}
          </Button>
          <Button size="sm" onClick={onClear}>
            {t('sequences.viewer.clear')}
          </Button>
        </div>
      </div>
      {qualifiers.length > 0 ? (
        <DescriptionList
          labelWidth={120}
          items={qualifiers.map(([k, v]) => [
            k.replace(/_/g, ' '),
            <span key={k} className="break-words">
              {v}
            </span>,
          ])}
        />
      ) : null}
      {protein ? (
        <div className="flex flex-col gap-1">
          <span className="text-label text-fg-muted">
            {t('sequences.viewer.translation')}
          </span>
          <code className="num max-h-24 overflow-auto break-all rounded-md bg-surface-muted p-2 text-label">
            {protein}
          </code>
        </div>
      ) : null}
    </Card>
  )
}

function RangeControls({
  length,
  from,
  to,
  span,
  onZoom,
  onMove,
  onReset,
}: {
  length: number
  from: number
  to: number
  span: number
  onZoom: (factor: number) => void
  onMove: (start: number) => void
  onReset: () => void
}) {
  const scrollId = useId()

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        icon="plus"
        aria-label={t('sequences.viewer.zoomIn')}
        onClick={() => onZoom(0.5)}
      />
      <Button
        size="sm"
        icon="minus"
        aria-label={t('sequences.viewer.zoomOut')}
        onClick={() => onZoom(2)}
      />
      <Button size="sm" onClick={onReset} disabled={span === length}>
        {t('sequences.viewer.zoomReset')}
      </Button>
      <span id={scrollId} className="sr-only">
        {t('sequences.viewer.scroll')}
      </span>
      <Slider
        aria-labelledby={scrollId}
        className="min-w-32 flex-1"
        min={1}
        max={Math.max(2, length - span + 1)}
        value={from}
        disabled={span >= length}
        onValueChange={onMove}
      />
      <span className="num text-label text-fg-muted">
        {t('sequences.viewer.range', {
          start: formatBases(from),
          end: formatBases(to),
        })}
      </span>
    </div>
  )
}

function Bases({
  seq,
  from,
  to,
  selectedId,
}: {
  seq: ParsedSequence
  from: number
  to: number
  selectedId: number | null
}) {
  const span = to - from + 1
  const readable = span <= READABLE_BASES

  const rows = useMemo(() => {
    if (!readable) return []
    const owner: (SequenceFeature | undefined)[] = []

    for (const f of seq.features) {
      for (const p of f.parts) {
        const lo = Math.max(p.start, from)
        const hi = Math.min(p.end, to)

        for (let i = lo; i <= hi; i++) owner[i - from] ??= f
      }
    }

    const lines: {
      start: number
      cells: { ch: string; f?: SequenceFeature }[]
    }[] = []

    for (let i = 0; i < span; i += 60) {
      const cells = []

      for (let j = i; j < Math.min(span, i + 60); j++)
        cells.push({ ch: seq.residues[from - 1 + j] ?? '', f: owner[j] })
      lines.push({ start: from + i, cells })
    }

    return lines
  }, [seq, from, to, span, readable])

  return (
    <section className="flex flex-col gap-1.5">
      <SectionHeading as="h3">{t('sequences.viewer.bases')}</SectionHeading>
      {readable ? (
        <Card className="overflow-x-auto font-mono text-label leading-6">
          {rows.map((line) => (
            <div key={line.start} className="flex gap-3 whitespace-pre">
              <span className="num w-14 shrink-0 text-right text-fg-faint">
                {formatBases(line.start)}
              </span>
              <span>
                {line.cells.map((cell, i) => (
                  <span
                    key={line.start + i}
                    className={cn(
                      cell.f && 'rounded-sm',
                      i > 0 && i % 10 === 0 && 'ml-2',
                    )}
                    style={
                      cell.f
                        ? {
                            background: `color-mix(in srgb, ${featureColour(cell.f.type)} ${cell.f.id === selectedId ? 55 : 28}%, transparent)`,
                          }
                        : undefined
                    }
                  >
                    {cell.ch}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </Card>
      ) : (
        <p className="text-label text-fg-muted">
          {t('sequences.viewer.zoomToRead', { count: READABLE_BASES })}
        </p>
      )}
    </section>
  )
}
