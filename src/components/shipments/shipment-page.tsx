import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { RecordPage } from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { Button } from '#/components/ui/button'
import { TitleLoading } from '#/components/ui/title-loading'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { PageHeader } from '#/components/ui/layout'
import { RecordUnavailable } from '#/components/ui/record-unavailable'
import { t } from '#/copy'
import { now as appNow } from '#/lib/clock'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchShipment,
  fetchShipmentItems,
  shipmentKeys,
  shipmentReference,
} from '#/lib/shipments'
import type { ShipmentRow } from '#/lib/shipments'

import {
  CancelShipmentDialog,
  ReceiveShipmentDialog,
  useShipmentMoves,
} from './shipment-action-dialogs'
import { pluginRecordIdentity } from '#/components/extensions/plugin-record-bag'

import { EditShipmentDialog } from './shipment-dialogs'
import { ShipmentFacts, ShipmentManifest } from './shipment-detail-parts'
import { isLate, shipmentStatusLabel } from './shipments-shared'
import { toneOf } from '#/lib/status-tone'

type Tab = 'manifest' | 'details'

function stateLineFor(shipment: ShipmentRow, today: string) {
  if (shipment.status === 'cancelled') {
    return (
      <RecordStateLine tone="info">
        {shipment.cancel_reason
          ? t('shipments.page.cancelledBecause', {
              reason: shipment.cancel_reason,
            })
          : t('shipments.page.cancelled')}
      </RecordStateLine>
    )
  }

  if (isLate(shipment, today) && shipment.expected_on) {
    return (
      <RecordStateLine tone="warn">
        {t('shipments.page.late', { date: formatDate(shipment.expected_on) })}
      </RecordStateLine>
    )
  }

  return null
}

export function ShipmentPage({
  shipmentRef,
  canWrite,
}: {
  shipmentRef: string
  canWrite: boolean
}) {
  const shipment = useQuery({
    queryKey: shipmentKeys.one(shipmentRef),
    queryFn: () => fetchShipment(notebookDataClient, shipmentRef),
    staleTime: 5_000,
  })

  const row = shipment.data

  if (!row) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={[{ label: t('shipments.title'), link: { to: '/shipments' } }]}
          title={
            shipment.isLoading ? (
              <TitleLoading label={t('shipments.page.loading')} />
            ) : (
              t('shipments.page.notFound')
            )
          }
        />
        <RecordUnavailable
          query={shipment}
          what={t('shipments.page.what')}
          back={{ to: '/shipments', label: t('shipments.page.back') }}
        />
      </div>
    )
  }

  return <LoadedShipmentPage key={row.id} shipment={row} canWrite={canWrite} />
}

function LoadedShipmentPage({
  shipment,
  canWrite,
}: {
  shipment: ShipmentRow
  canWrite: boolean
}) {
  const [tab, setTab] = useState<Tab>('manifest')
  const [receiving, setReceiving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [editing, setEditing] = useState(false)

  const items = useQuery({
    queryKey: shipmentKeys.items(shipment.id),
    queryFn: () => fetchShipmentItems(notebookDataClient, shipment.id),
    staleTime: 5_000,
  })

  const moves = useShipmentMoves(
    shipment,
    () => {
      setReceiving(false)
      setCancelling(false)
    },
    // A refused move opens its dialog again, with what was typed still in it.
    (move) => {
      if (move === 'receive') setReceiving(true)

      if (move === 'cancel') setCancelling(true)
    },
  )

  const today = appNow().toISOString().slice(0, 10)
  const reference = shipmentReference(shipment.number)
  const canMove = canWrite && ['draft', 'in_transit'].includes(shipment.status)

  return (
    <RecordPage
      recordId={null}
      trail={[
        { label: t('shipments.title'), link: { to: '/shipments' } },
        { label: reference, mono: true },
      ]}
      title={shipment.counterparty}
      identifier={reference}
      status={{
        tone: toneOf(shipment.status),
        label: shipmentStatusLabel(shipment),
      }}
      facts={factsFor(shipment)}
      pluginRecord={pluginRecordIdentity({
        id: shipment.id,
        kind: 'shipment',
        identifier: reference,
        title: shipment.counterparty,
        status: shipment.status,
      })}
      actions={
        canMove ? (
          <ShipmentPrimaryAction
            shipment={shipment}
            pending={moves.send.isPending}
            onSend={() => moves.send.mutate()}
            onReceive={() => setReceiving(true)}
          />
        ) : null
      }
      moreLabel={t('shipments.page.moreActions')}
      more={
        canMove ? (
          <>
            <DropdownMenuItem
              disabled={items.isPending}
              onClick={() => setEditing(true)}
            >
              {t('shipments.detail.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setCancelling(true)}>
              {t('shipments.detail.cancelShipment')}
            </DropdownMenuItem>
          </>
        ) : null
      }
      stateLine={stateLineFor(shipment, today)}
      tabs={{
        mode: 'state',
        label: t('shipments.page.sections'),
        value: tab,
        onValueChange: (next) =>
          setTab(next === 'details' ? 'details' : 'manifest'),
        items: [
          {
            key: 'manifest',
            label: t('shipments.detail.manifest'),
            count: items.data?.length,
          },
          { key: 'details', label: t('shipments.page.details') },
        ],
      }}
      overlays={
        <>
          <ReceiveShipmentDialog
            shipment={shipment}
            items={items.data ?? []}
            loading={items.isPending}
            open={receiving}
            onOpenChange={setReceiving}
            moves={moves}
          />
          <CancelShipmentDialog
            shipment={shipment}
            open={cancelling}
            onOpenChange={setCancelling}
            moves={moves}
          />
          <EditShipmentDialog
            shipment={shipment}
            items={items.data ?? []}
            open={editing}
            onOpenChange={setEditing}
          />
        </>
      }
    >
      {tab === 'manifest' ? (
        <ShipmentManifest
          items={items.data ?? []}
          loading={items.isPending}
          receiving={false}
          arrived={{}}
          lineNotes={{}}
          onArrived={() => undefined}
          onNote={() => undefined}
        />
      ) : (
        <ShipmentFacts shipment={shipment} />
      )}
    </RecordPage>
  )
}

function factsFor(shipment: ShipmentRow) {
  return [
    {
      label: t('shipments.columns.direction'),
      value: t(`shipments.directions.${shipment.direction}`),
    },
    ...(shipment.carrier
      ? [{ label: t('shipments.columns.carrier'), value: shipment.carrier }]
      : []),
    ...(shipment.expected_on
      ? [
          {
            label: t('shipments.columns.expected'),
            value: formatDate(shipment.expected_on),
          },
        ]
      : []),
  ]
}

function ShipmentPrimaryAction({
  shipment,
  pending,
  onSend,
  onReceive,
}: {
  shipment: ShipmentRow
  pending: boolean
  onSend: () => void
  onReceive: () => void
}) {
  const outbound = shipment.direction === 'outbound'

  if (shipment.status === 'draft') {
    return (
      <Button variant="primary" disabled={pending} onClick={onSend}>
        {outbound
          ? t('shipments.detail.markInTransit')
          : t('shipments.detail.markOnItsWay')}
      </Button>
    )
  }

  return (
    <Button variant="primary" onClick={onReceive}>
      {outbound ? t('shipments.detail.deliver') : t('shipments.detail.receive')}
    </Button>
  )
}
