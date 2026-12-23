import { Link } from '@tanstack/react-router'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import {
  DescriptionList,
  Inspector,
  InspectorHeader,
  InspectorBody,
} from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { datasetIssueSummary, datasetValidation } from './datasets-data'
import type { DatasetListRow } from './datasets-data'
import { formatDate } from '#/lib/format-date'
import { SectionHeading } from '#/components/ui/section-heading'

function dayLabel(value: string): string {
  return formatDate(value)
}

export function DatasetIssueActions({ dataset }: { dataset: DatasetListRow }) {
  const missingUnit = dataset.missingUnitFields.length > 0
  const outOfRange = dataset.outOfRange > 0

  if (!missingUnit && !outOfRange) return null

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {missingUnit ? (
        <>
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link
                to="/models"
                search={{ q: dataset.model, tab: undefined }}
              />
            }
          >
            {t('data.datasetInspector.setUnitModel')}
          </Button>
          <Button size="sm" nativeButton={false} render={<Link to="/import" />}>
            {t('data.datasetInspector.reImportUnitColumn')}
          </Button>
        </>
      ) : null}
      {outOfRange ? (
        <Button
          size="sm"
          nativeButton={false}
          render={
            <Link
              to="/datasets/$datasetId/rows"
              params={{ datasetId: dataset.uuid }}
            />
          }
        >
          {t('data.datasetInspector.showValues')}
        </Button>
      ) : null}
    </div>
  )
}

export function DatasetInspector({ dataset }: { dataset: DatasetListRow }) {
  const validation = datasetValidation(dataset)
  const hasIssues = dataset.issues > 0

  return (
    <Inspector aria-label={t('data.datasetInspector.ariaDataset')} flush>
      <InspectorHeader
        identifier={dataset.id}
        title={dataset.name}
        titleRender={
          <Link
            to="/datasets/$datasetId"
            params={{ datasetId: dataset.uuid }}
          />
        }
        status={<Status tone={validation.tone}>{validation.label}</Status>}
      />
      <InspectorBody>
        {hasIssues ? (
          <section>
            <SectionHeading level="small" className="mb-1.5">
              {t('data.datasetInspector.issues')}
            </SectionHeading>
            <p className="text-label text-fg-muted">
              {datasetIssueSummary(dataset)}
            </p>
            <DatasetIssueActions dataset={dataset} />
          </section>
        ) : null}
        <section>
          <SectionHeading level="small" className="mb-1.5">
            {t('data.datasetInspector.details')}
          </SectionHeading>
          <DescriptionList
            labelWidth={88}
            items={[
              [
                t('data.datasetInspector.rows'),
                dataset.rows.toLocaleString('en-GB'),
              ],
              [t('data.datasetInspector.model'), dataset.model],
              [
                t('data.datasetInspector.experiment'),
                dataset.experimentId ?? '—',
              ],
              [t('data.datasetInspector.updated'), dayLabel(dataset.updatedAt)],
            ]}
          />
        </section>
      </InspectorBody>
    </Inspector>
  )
}
