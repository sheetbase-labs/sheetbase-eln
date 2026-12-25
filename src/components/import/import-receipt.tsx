import { objectLinkClass } from '#/components/ui/object-link'
import { cn } from '#/lib/utils'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'

import { t } from '#/copy'
import { Banner } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { FileDrop } from '#/components/ui/file-drop'
import { PageHeader, Section, DescriptionList } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { TableBox } from '#/components/ui/table'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import { uploadImportFile } from '#/lib/import/data'
import type { DatasetImportRecord } from '#/lib/import/types'
import { safeReturnTo } from '#/lib/create-context-search'

import { carriedOverSettings, receiptPresentation } from './import-receipt-data'

type MappingSource = ReturnType<typeof receiptPresentation>['sources'][number]

function MappingTable({
  sources,
  fields,
}: {
  sources: MappingSource[]
  fields: ReadonlyArray<{ id: string; label: string }>
}) {
  const columns = useMemo<RegistryColumn<MappingSource>[]>(() => {
    const nameOf = (fieldId: string) =>
      fields.find((field) => field.id === fieldId)?.label ?? fieldId

    return [
      {
        id: 'fileColumn',
        header: t('data.importReceipt.fileColumn'),
        accessorFn: (entry) => entry.source,
        enableHiding: false,
        cell: ({ row }) => row.original.source,
      },
      {
        id: 'datasetField',
        header: t('data.importReceipt.datasetField'),
        accessorFn: (entry) => nameOf(entry.fieldId ?? ''),
        cell: ({ row }) => nameOf(row.original.fieldId ?? ''),
      },
      {
        id: 'sourceUnit',
        header: t('data.importReceipt.sourceUnit'),
        accessorFn: (entry) => entry.sourceUnit ?? '',
        cell: ({ row }) =>
          row.original.sourceUnit ?? t('data.importReceipt.notDeclared'),
      },
      {
        id: 'storageUnit',
        header: t('data.importReceipt.storageUnit'),
        accessorFn: (entry) => entry.unit ?? '',
        cell: ({ row }) => row.original.unit ?? '—',
      },
    ]
  }, [fields])

  return (
    <RegistryGrid
      label={t('data.importReceipt.mappingUsed')}
      rows={sources}
      columns={columns}
      getRowId={(entry) => entry.source}
      selectable={false}
    />
  )
}

export function ImportReceipt({
  importId,
  receipt,
  fields,
  returnTo,
}: {
  importId: string
  receipt: DatasetImportRecord
  fields: ReadonlyArray<{ id: string; label: string }>
  returnTo?: string
}) {
  const navigate = useNavigate()
  const [error, setError] = useState('')

  const returnPath =
    safeReturnTo(returnTo) ??
    (receipt.experiment_record_id
      ? `/experiments/${encodeURIComponent(receipt.experiment_record_id)}/notebook`
      : undefined)

  const { filename, parser, sources, worksheet, checksum, rows } =
    receiptPresentation(receipt)

  async function uploadCorrected(file: File) {
    setError('')

    try {
      const upload = await uploadImportFile({
        file,
        datasetId: receipt.dataset_id,
      })

      await navigate({
        to: '/import/$importId',
        params: { importId: upload.fileId },
        search: { ...carriedOverSettings(receipt), returnTo: returnPath },
      })
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : t('data.importReceipt.correctedFileCouldUploaded'),
      )
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto">
      <PageHeader
        trail={[
          {
            label: t('data.importReceipt.datasets'),
            link: { to: '/datasets' },
          },
          { label: t('data.importReceipt.importReceipt') },
        ]}
        title={filename}
        actions={
          <>
            <Button
              nativeButton={false}
              render={
                <Link
                  to="/datasets/$datasetId"
                  params={{ datasetId: receipt.dataset_id }}
                />
              }
            >
              {t('data.importReceipt.openDatasetButton')}
            </Button>
            <Button
              variant="primary"
              nativeButton={false}
              render={
                <Link
                  to="/analysis/new"
                  search={{
                    mode: 'chart',
                    dataset: receipt.dataset_id,
                    returnTo: `/datasets/${receipt.dataset_id}`,
                  }}
                />
              }
            >
              {t('data.importReceipt.chartData')}
            </Button>
          </>
        }
        meta={
          <>
            <Status tone="ok">{t('data.importReceipt.committed')}</Status>
            <span>{formatNotebookDateTime(receipt.created_at)}</span>
            <span className="mono max-lg:hidden">
              {t('data.importReceipt.importId', { id: importId.slice(0, 8) })}
            </span>
          </>
        }
      />
      <div className="grid gap-5 px-4 py-4 md:px-6">
        {returnPath ? (
          <Link to={returnPath} className="text-link">
            {t('data.importReceipt.backTo')}{' '}
            {returnPath ===
            `/experiments/${receipt.experiment_record_id}/notebook`
              ? t('data.importReceipt.theNotebook')
              : t('data.importReceipt.whereWere')}
          </Link>
        ) : null}
        <Banner tone="info" title={t('data.importReceipt.importCommitted')}>
          {t('data.importReceipt.readOnlyReceiptFile')}
        </Banner>
        {error ? (
          <Banner tone="bad" title={t('data.importReceipt.uploadError')}>
            {error}
          </Banner>
        ) : null}

        <Section title={t('data.importReceipt.receipt')}>
          <DescriptionList
            labelWidth={120}
            className="gap-y-1 text-body"
            items={[
              [
                t('data.importReceipt.dataset'),
                <Link
                  key="dataset"
                  to="/datasets/$datasetId"
                  params={{ datasetId: receipt.dataset_id }}
                  search={{ view: 'imports' }}
                  className={cn(objectLinkClass)}
                >
                  {t('data.importReceipt.openDataset')}
                </Link>,
              ],
              [t('data.importReceipt.parser'), parser],
              [t('data.importReceipt.worksheet'), worksheet],
              [
                t('data.importReceipt.sha256'),
                <span key="sha" className="break-all font-mono text-caption">
                  {checksum}
                </span>,
              ],
              [t('data.importReceipt.rows'), rows],
              ...(receipt.snapshot_version_id
                ? [
                    [
                      t('data.importReceipt.snapshot'),
                      <Link
                        key="snapshot"
                        to="/datasets/$datasetId/rows"
                        params={{ datasetId: receipt.dataset_id }}
                        search={{ snapshot: receipt.snapshot_version_id }}
                        className="text-link"
                      >
                        {receipt.snapshot_version_id.slice(0, 8)}
                      </Link>,
                    ] satisfies [React.ReactNode, React.ReactNode],
                  ]
                : []),
            ]}
          />
        </Section>

        {sources.length ? (
          <Section
            title={t('data.importReceipt.mappingUsed')}
            count={sources.length}
          >
            <TableBox>
              <MappingTable sources={sources} fields={fields} />
            </TableBox>
          </Section>
        ) : null}

        <Section title={t('data.importReceipt.uploadCorrectedFile')}>
          <FileDrop
            label={t('data.importReceipt.correctedFile')}
            inputLabel={t('data.importReceipt.correctedFile')}
            hint={t('data.importReceipt.startsNewImportInto')}
            accept=".csv,.tsv,.tab,.txt,.json,.xlsx,.parquet,text/csv,text/tab-separated-values,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onFile={(file) => (file ? uploadCorrected(file) : undefined)}
          />
        </Section>
      </div>
    </div>
  )
}
