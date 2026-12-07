import { useState } from 'react'

import { AddedFields } from '#/components/models/added-fields'
import { formatInstrumentDay } from '#/components/instruments/instruments-data'
import type { InstrumentRow } from '#/components/instruments/instruments-data'
import { EditInstrumentDialog } from '#/components/instruments/edit-instrument-dialog'
import { Button } from '#/components/ui/button'
import { RecordProperties } from '#/components/record-page/record-side-panel'
import { InspectorSection, Muted } from '#/components/ui/layout'
import { useHasCapability } from '#/lib/use-capability'
import { formatDate } from '#/lib/format-date'
import { instrumentTypeLabel } from '#/lib/instrument-type-label'
import { t } from '#/copy'

export interface InstrumentWeekBooking {
  id: string
  title: string
  starts_at: string
  created_by_user_id: string | null
}

export function InstrumentSidePanel({
  instrument,
  userLabel,
  week,
}: {
  instrument: InstrumentRow
  userLabel: (userId: string) => string
  week: readonly InstrumentWeekBooking[]
}) {
  const i = instrument
  const canEdit = useHasCapability('instrument.manage') && !i.retiredAt
  const [editing, setEditing] = useState(false)

  return (
    <>
      <RecordProperties
        action={
          canEdit ? (
            <Button
              variant="quiet"
              size="sm"
              icon="edit"
              onClick={() => setEditing(true)}
            >
              {t('library.instruments.record.editDetails')}
            </Button>
          ) : null
        }
        items={[
          {
            label: t('library.instruments.record.typeField'),
            value: instrumentTypeLabel(i.instrumentType),
          },
          {
            label: t('library.instruments.record.manufacturerField'),
            value: i.vendor,
          },
          { label: t('library.instruments.record.modelField'), value: i.model },
          {
            label: t('library.instruments.record.serialField'),
            value: i.serialNumber,
            mono: true,
          },
          {
            label: t('library.instruments.record.createdField'),
            value: i.createdAt
              ? i.createdByUserId
                ? t('library.instruments.record.createdOnBy', {
                    date: formatInstrumentDay(i.createdAt),
                    name: userLabel(i.createdByUserId),
                  })
                : formatInstrumentDay(i.createdAt)
              : null,
          },
        ]}
      />
      {canEdit ? (
        <EditInstrumentDialog
          instrument={i}
          open={editing}
          onOpenChange={setEditing}
        />
      ) : null}
      <AddedFields modelKey="instrument" objectId={i.id} labelWidth={104} />
      <InspectorSection
        title={t('library.instruments.record.bookingsThisWeek')}
      >
        {week.length ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
            {week.map((b) => (
              <li key={b.id}>
                {formatDate(b.starts_at, {
                  year: false,
                  weekday: true,
                  time: true,
                })}{' '}
                ·{' '}
                {b.created_by_user_id
                  ? userLabel(b.created_by_user_id)
                  : b.title}
              </li>
            ))}
          </ul>
        ) : (
          <Muted>{t('library.instruments.record.noneInTheNextSeven')}</Muted>
        )}
      </InspectorSection>
    </>
  )
}
