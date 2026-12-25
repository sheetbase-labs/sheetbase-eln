import type { ComponentProps } from 'react'

import { Button } from '#/components/ui/button'
import { InspectorSection } from '#/components/ui/layout'
import { AddedFields } from '#/components/models/added-fields'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { SampleLabelCard } from '#/components/samples/sample-label-card'
import type { useLabelTemplateChoice } from '#/components/samples/use-label-template-choice'
import type { MaterialListRow } from '#/components/materials/materials-data'
import { t } from '#/copy'

import { LOT_PAGE_FIELDS, dayLabel } from './-lot-page-model'

export function LotSidePanel({
  recordId,
  row,
  identifier,
  title,
  labelChoice,
  labelSource,
  hazards,
  replacement,
  certificateId,
  onShowHistory,
}: {
  recordId: string
  row: MaterialListRow
  identifier: string
  title: string
  labelChoice: ReturnType<typeof useLabelTemplateChoice>
  labelSource: ComponentProps<typeof SampleLabelCard>['source']
  hazards: ComponentProps<typeof SampleLabelCard>['hazards']
  replacement: { targetIdentifier: string; reason: string | null } | null

  certificateId?: string | null
  onShowHistory: () => void
}) {
  return (
    <RecordSide
      properties={
        <>
          <RecordProperties
            items={[
              {
                label: t('library.materials.lot.catalogue'),
                value: row.catalogNo,
                mono: true,
              },
              {
                label: t('library.materials.lot.received'),
                value: row.received ? dayLabel(row.received) : null,
              },
              {
                label: t('library.materials.lot.expiry'),

                value:
                  row.expiry && !row.expiryNote ? dayLabel(row.expiry) : null,
              },
            ]}
          />
          <AddedFields
            modelKey="material"
            objectId={row.id}
            labelWidth={104}
            exclude={LOT_PAGE_FIELDS}
          />
        </>
      }
      extra={
        replacement ? (
          <InspectorSection title={t('library.materials.lot.replacementLot')}>
            <p className="text-label text-fg-muted">
              {`${replacement.targetIdentifier}${replacement.reason ? ` · ${replacement.reason}` : ''}`}
            </p>
          </InspectorSection>
        ) : null
      }
      label={
        <InspectorSection title={t('safety.label.title')}>
          <SampleLabelCard
            record={{ identifier, title }}
            template={labelChoice.chosen}
            source={labelSource}
            hazards={hazards}
          />
          <Button
            size="sm"
            className="mt-2"
            data-print-hide
            onClick={() => window.print()}
          >
            {t('safety.label.print')}
          </Button>
        </InspectorSection>
      }
      aliasRecordId={recordId}
      links={{
        id: recordId,
        exclude: certificateId ? [certificateId] : undefined,
      }}
      activity={{ recordId, onShowHistory }}
    />
  )
}
