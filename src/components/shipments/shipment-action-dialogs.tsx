import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  cancelShipment,
  markShipmentInTransit,
  messageOf,
  receiveShipment,
  shipmentKeys,
  shipmentReference,
} from '#/lib/shipments'
import type { ShipmentItem, ShipmentRow } from '#/lib/shipments'

import {
  drawShipmentGuess,
  putShipmentsBack,
  shipmentGuess,
} from './shipment-guess'

import { ShipmentManifest } from './shipment-detail-parts'

/**
 * The three things that move a shipment on: send it, receive it, cancel it.
 * The shipment changes on screen at once. If the server refuses, it goes back,
 * the reason is shown and `onFailed` lets the dialog open again with what was
 * typed still in it.
 */
export function useShipmentMoves(
  shipment: ShipmentRow,
  onDone: () => void,
  onFailed?: (move: 'send' | 'receive' | 'cancel') => void,
  client: DataClient = notebookDataClient,
) {
  const queryClient = useQueryClient()

  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: shipmentKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['work-items'] })
  }

  const move = <Input,>(
    name: 'send' | 'receive' | 'cancel',
    guess: (row: ShipmentRow, input: Input) => ShipmentRow,
    save: (input: Input) => Promise<void>,
  ) => ({
    mutationFn: save,
    onMutate: async (input: Input) => {
      await queryClient.cancelQueries({ queryKey: shipmentKeys.all })
      onDone()
      toast.success(t('shipments.detail.saved'))

      return {
        saved: drawShipmentGuess(queryClient, shipment.id, (row) =>
          guess(row, input),
        ),
      }
    },
    onSuccess: settle,
    onError: (
      error: Error,
      _input: Input,
      context: { saved: ReturnType<typeof drawShipmentGuess> } | undefined,
    ) => {
      putShipmentsBack(queryClient, context?.saved ?? [])
      toast.error(messageOf(error, t('shipments.detail.couldNotSave')))
      onFailed?.(name)
      settle()
    },
  })

  const send = useMutation(
    move(
      'send',
      (row: ShipmentRow, _input: void) =>
        shipmentGuess.send(row, new Date().toISOString().slice(0, 10)),
      () =>
        markShipmentInTransit(client, {
          shipmentId: shipment.id,
          shippedOn: '',
          carrier: '',
          trackingReference: '',
          expectedOn: '',
        }),
    ),
  )

  const receive = useMutation(
    move(
      'receive',
      (
        row: ShipmentRow,
        input: {
          items: readonly ShipmentItem[]
          arrived: Record<string, boolean>
          notes: Record<string, string>
          condition: string
        },
      ) =>
        shipmentGuess.receive(row, input.condition, new Date().toISOString()),
      (input) =>
        receiveShipment(client, {
          shipmentId: shipment.id,
          results: input.items.map((item) => ({
            item_id: item.id,
            received: input.arrived[item.id] ?? true,
            note: (input.notes[item.id] ?? '').trim() || null,
          })),
          conditionNote: input.condition,
        }),
    ),
  )

  const cancel = useMutation(
    move(
      'cancel',
      (row: ShipmentRow, reason: string) => shipmentGuess.cancel(row, reason),
      (reason: string) => cancelShipment(client, shipment.id, reason),
    ),
  )

  return { send, receive, cancel }
}

export type ShipmentMoves = ReturnType<typeof useShipmentMoves>

export function ReceiveShipmentDialog({
  shipment,
  items,
  loading,
  open,
  onOpenChange,
  moves,
}: {
  shipment: ShipmentRow
  items: readonly ShipmentItem[]
  loading: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  moves: ShipmentMoves
}) {
  const [arrived, setArrived] = useState<Record<string, boolean>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [condition, setCondition] = useState('')

  const outbound = shipment.direction === 'outbound'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(720px,calc(100vw-32px))]">
        <DialogHeader
          title={t(
            outbound
              ? 'shipments.detail.deliverTitle'
              : 'shipments.detail.receiveTitle',
            { reference: shipmentReference(shipment.number) },
          )}
          description={t('shipments.detail.receiveHint')}
        />
        <DialogBody>
          <div className="flex flex-col gap-4">
            <ShipmentManifest
              items={[...items]}
              loading={loading}
              receiving
              arrived={arrived}
              lineNotes={notes}
              onArrived={(itemId, next) =>
                setArrived((current) => ({ ...current, [itemId]: next }))
              }
              onNote={(itemId, note) =>
                setNotes((current) => ({ ...current, [itemId]: note }))
              }
            />
            <Field
              label={t('shipments.detail.conditionLabel')}
              hint={t('shipments.detail.conditionHint')}
            >
              <Input
                value={condition}
                maxLength={2000}
                onChange={(e) => setCondition(e.target.value)}
              />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="quiet" />}>
            {t('shipments.form.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={moves.receive.isPending || loading}
            onClick={() =>
              moves.receive.mutate({ items, arrived, notes, condition })
            }
          >
            {t('shipments.detail.confirmReceive')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CancelShipmentDialog({
  shipment,
  open,
  onOpenChange,
  moves,
}: {
  shipment: ShipmentRow
  open: boolean
  onOpenChange: (open: boolean) => void
  moves: ShipmentMoves
}) {
  const [reason, setReason] = useState('')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('shipments.detail.cancelTitle', {
            reference: shipmentReference(shipment.number),
          })}
        />
        <DialogBody>
          <Field label={t('shipments.detail.cancelWhy')}>
            <Input
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="quiet" />}>
            {t('shipments.detail.keep')}
          </DialogClose>
          <Button
            variant="danger"
            disabled={moves.cancel.isPending}
            onClick={() => moves.cancel.mutate(reason)}
          >
            {t('shipments.detail.confirmCancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
