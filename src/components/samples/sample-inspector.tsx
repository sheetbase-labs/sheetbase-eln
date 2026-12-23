import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  DescriptionList,
  Inspector,
  InspectorHeader,
  InspectorBody,
  InspectorSection,
} from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { fetchLineageGraph, lineageDataClient } from '#/lib/lineage-data'
import { notebookDataClient } from '#/lib/notebook-data'
import type { SampleRecord } from '#/lib/samples'
import { sampleStatus } from './samples-data'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'

function quantityLabel(record: SampleRecord): string {
  if (record.quantity == null) return '—'

  const amount = record.quantity.toLocaleString('en-GB', {
    maximumFractionDigits: 2,
  })

  return record.quantityUnit ? `${amount} ${record.quantityUnit}` : amount
}

function dayLabel(value: string | null): string | null {
  if (!value) return null

  return formatDate(value)
}

function useSampleCitations(sample: SampleRecord) {
  return useQuery({
    queryKey: ['ui-port', 'sample-inspector', 'citations', sample.id],
    queryFn: async () => {
      const links = await notebookDataClient.list<{
        source_record_id: string
      }>(
        'record_links',
        `?target_record_id=eq.${encodeURIComponent(sample.id)}&link_type=eq.sample&select=source_record_id`,
      )

      const ids = [...new Set(links.map((link) => link.source_record_id))]

      if (ids.length === 0) return []

      return notebookDataClient.list<{
        id: string
        identifier: string
        title: string
      }>(
        'records',
        `?id=in.(${ids.map(encodeURIComponent).join(',')})&deleted_at=is.null&select=id,identifier,title`,
      )
    },
    staleTime: 15_000,
  })
}

export function SampleInspector({ sample }: { sample: SampleRecord }) {
  const status = sampleStatus(
    sample.status,
    sample.releasedAt,
    sample.storageLocation,
  )

  const lineage = useQuery({
    queryKey: ['ui-port', 'sample-inspector', 'lineage', sample.id],
    queryFn: () => fetchLineageGraph(lineageDataClient, sample.id, 1),
    staleTime: 15_000,
  })

  const citations = useSampleCitations(sample)

  const derived = (lineage.data?.nodes ?? []).filter(
    (node) =>
      node.entityType === 'sample' &&
      node.recordId !== sample.id &&
      node.direction === 'downstream',
  )

  const holdUntil = dayLabel(sample.holdUntil)

  return (
    <Inspector aria-label={t('library.samples.sampleInspector.sample')} flush>
      <InspectorHeader
        identifier={sample.identifier}
        title={sample.title}
        titleRender={
          <Link to="/samples/$sampleId" params={{ sampleId: sample.id }} />
        }
        status={
          <>
            <Status tone={status.tone}>{status.label}</Status>
            {sample.quantity != null ? (
              <span className="text-fg-muted">
                {' · '}
                {t('library.samples.sampleInspector.left', {
                  sample: quantityLabel(sample),
                })}
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/samples/$sampleId"
                  params={{ sampleId: sample.id }}
                  search={{ withdraw: true }}
                />
              }
            >
              {t('library.samples.sampleInspector.withdraw')}
            </Button>
          </>
        }
      />
      <InspectorBody>
        <InspectorSection
          title={t('library.samples.sampleInspector.keyProperties')}
        >
          <DescriptionList
            hideEmpty
            labelWidth={88}
            items={[
              [
                t('library.samples.sampleInspector.type'),
                sample.sampleType ?? '—',
              ],
              [
                t('library.samples.sampleInspector.quantity'),
                quantityLabel(sample),
              ],
              [
                t('library.samples.sampleInspector.location'),
                sample.storageLocation ?? '—',
              ],
              ...(holdUntil
                ? ([
                    [t('library.samples.sampleInspector.holdLimit'), holdUntil],
                  ] satisfies [string, string][])
                : []),
              [
                t('library.samples.sampleInspector.registered'),
                dayLabel(sample.createdAt) ?? '—',
              ],
            ]}
          />
        </InspectorSection>
        <InspectorSection
          title={t('library.samples.sampleInspector.derivedSamples')}
        >
          <p className="text-label text-fg-muted">
            {lineage.isLoading
              ? t('library.samples.sampleInspector.readingLineage')
              : derived.length === 0
                ? t('library.samples.sampleInspector.nothingHasBeenMadeFrom')
                : t('library.samples.sampleInspector.madeFromThisSample', {
                    count: derived.length,
                  })}
            {derived.length > 0 ? (
              <>
                {' · '}
                <Link
                  to="/samples/$sampleId/lineage"
                  params={{ sampleId: sample.id }}
                  className="text-link"
                >
                  {t('library.samples.sampleInspector.seeLineage')}
                </Link>
              </>
            ) : null}
          </p>
        </InspectorSection>
        {citations.data?.length ? (
          <InspectorSection title={t('library.samples.sampleInspector.usedIn')}>
            <ul className="flex flex-col gap-1">
              {citations.data.map((experiment) => (
                <li key={experiment.id} className="text-label">
                  <Link
                    to="/experiments/$expId"
                    params={{ expId: experiment.id }}
                    className="text-link mono"
                  >
                    {experiment.identifier}
                  </Link>
                  {' · '}
                  {experiment.title}
                </li>
              ))}
            </ul>
          </InspectorSection>
        ) : null}
      </InspectorBody>
    </Inspector>
  )
}
