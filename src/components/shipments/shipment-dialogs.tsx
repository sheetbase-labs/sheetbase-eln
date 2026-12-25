import { cn } from '#/lib/utils'
import { Textarea } from '#/components/ui/textarea'
import { CreateDialogContent, CreateForm } from '#/components/ui/create-dialog'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useRecordModelProjects } from '#/components/models/models-data'
import { RecordPickerDialog } from '#/components/record-picker/record-picker'
import { Button } from '#/components/ui/button'
import { DateField } from '#/components/ui/date-field'
import { Dialog, DialogContent, DialogHeader } from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  createShipment,
  markShipmentInTransit,
  messageOf,
  shipmentKeys,
  updateShipment,
  shipmentReference,
} from '#/lib/shipments'
import type {
  ManifestLine,
  ShipmentDirection,
  ShipmentItem,
  ShipmentRow,
} from '#/lib/shipments'

const client = notebookDataClient

let lineCounter = 0

const DIRECTIONS = ['outbound', 'inbound'] as const

function directionOf(optionValue: string): ShipmentDirection {
  return DIRECTIONS.find((direction) => direction === optionValue) ?? 'outbound'
}

function blankLine(): ManifestLine {
  lineCounter += 1

  return {
    key: `line-${lineCounter}`,
    record_id: null,
    identifier: null,
    title: '',
    quantity: '',
    unit: '',
    note: '',
  }
}

export function NewShipmentDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CreateDialogContent size="lg">
        <DialogHeader title={t('shipments.form.title')} />
        {open ? <NewShipmentForm onClose={() => onOpenChange(false)} /> : null}
      </CreateDialogContent>
    </Dialog>
  )
}

function linesFromItems(items: readonly ShipmentItem[]): ManifestLine[] {
  return items.map((item) => ({
    key: `item-${item.id}`,
    record_id: item.record_id,
    identifier: item.identifier,
    title: item.title,
    quantity: item.quantity == null ? '' : String(Number(item.quantity)),
    unit: item.unit ?? '',
    note: item.note ?? '',
  }))
}

interface ShipmentValues {
  counterparty: string
  carrier: string
  trackingReference: string
  expectedOn: string
  notes: string
  direction: ShipmentDirection
  projectId: string | null
  lines: ManifestLine[]
  manifestOpen: boolean
}

async function persistShipment(
  shipment: ShipmentRow | undefined,
  values: ShipmentValues,
  send: boolean,
): Promise<ShipmentRow> {
  const { direction, projectId, manifestOpen, lines, ...text } = values

  if (shipment) {
    return updateShipment(client, {
      shipmentId: shipment.id,
      ...text,
      lines: manifestOpen ? lines : null,
    })
  }

  const created = await createShipment(client, {
    direction,
    ...text,
    projectId,
    lines,
  })

  if (send) {
    await markShipmentInTransit(client, {
      shipmentId: created.id,
      shippedOn: '',
      carrier: '',
      trackingReference: '',
      expectedOn: '',
    })
  }

  return created
}

function useSaveShipment(
  shipment: ShipmentRow | undefined,
  onClose: () => void,
  values: () => ShipmentValues,
) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (send: boolean) => persistShipment(shipment, values(), send),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: shipmentKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['work-items'] })
      toast.success(
        t(shipment ? 'shipments.form.updated' : 'shipments.form.created', {
          reference: shipmentReference(created.number),
        }),
      )
      onClose()
    },
    onError: (e) => toast.error(messageOf(e, t('shipments.form.couldNotSave'))),
  })
}

function useShipmentFields(editing?: {
  shipment: ShipmentRow
  items: readonly ShipmentItem[]
}) {
  const shipment = editing?.shipment

  const [direction, setDirection] = useState<ShipmentDirection>(
    shipment?.direction ?? 'outbound',
  )

  const [counterparty, setCounterparty] = useState(shipment?.counterparty ?? '')
  const [carrier, setCarrier] = useState(shipment?.carrier ?? '')
  const [tracking, setTracking] = useState(shipment?.tracking_reference ?? '')

  const [expectedOn, setExpectedOn] = useState<string | undefined>(
    shipment?.expected_on ?? undefined,
  )

  const [projectId, setProjectId] = useState(shipment?.project_id ?? '')
  const [notes, setNotes] = useState(shipment?.notes ?? '')

  const [lines, setLines] = useState<ManifestLine[]>(() =>
    linesFromItems(editing?.items ?? []),
  )

  return {
    direction,
    setDirection,
    counterparty,
    setCounterparty,
    carrier,
    setCarrier,
    tracking,
    setTracking,
    expectedOn,
    setExpectedOn,
    projectId,
    setProjectId,
    notes,
    setNotes,
    lines,
    setLines,
  }
}

// On a phone each line is a small block of its own boxes, not a table row.
const PHONE_LINE =
  'max-md:grid max-md:grid-cols-[1fr_1fr_auto] max-md:gap-2 max-md:border-b max-md:border-border-subtle max-md:p-3 max-md:last:border-b-0'

const PHONE_CELL = 'max-md:h-auto max-md:border-0 max-md:p-0 max-md:first:pl-0'

// The column heads name the boxes on a desktop.
const LINE_INPUT = 'md:placeholder:text-transparent'

function ManifestEditor({
  lines,
  setLines,
  onPick,
}: {
  lines: ManifestLine[]
  setLines: React.Dispatch<React.SetStateAction<ManifestLine[]>>
  onPick: () => void
}) {
  function updateLine(key: string, patch: Partial<ManifestLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-label font-medium text-fg">
          {t('shipments.form.manifest')}
        </span>
        <Button size="sm" onClick={onPick}>
          {t('shipments.form.addRecords')}
        </Button>
        <Button size="sm" onClick={() => setLines((c) => [...c, blankLine()])}>
          {t('shipments.form.addLine')}
        </Button>
      </div>
      <TableBox>
        <Table
          aria-label={t('shipments.form.manifest')}
          className="max-md:block"
        >
          <TableHeader className="max-md:hidden">
            <TableRow>
              <TableHead>{t('shipments.form.lineName')}</TableHead>
              <TableHead className="w-24">
                {t('shipments.form.lineQuantity')}
              </TableHead>
              <TableHead className="w-24">
                {t('shipments.form.lineUnit')}
              </TableHead>
              <TableHead>{t('shipments.form.lineNote')}</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody
            className="max-md:block"
            empty={t('shipments.form.emptyManifest')}
            colSpan={5}
          >
            {lines.map((line) => (
              <TableRow key={line.key} className={PHONE_LINE}>
                <TableCell className={cn(PHONE_CELL, 'max-md:col-span-2')}>
                  {line.record_id ? (
                    <span className="flex items-baseline gap-2">
                      <span className="mono text-fg-muted">
                        {line.identifier}
                      </span>
                      <span className="truncate">{line.title}</span>
                    </span>
                  ) : (
                    <Input
                      aria-label={t('shipments.form.lineName')}
                      placeholder={t('shipments.form.lineName')}
                      className={LINE_INPUT}
                      value={line.title}
                      onChange={(e) =>
                        updateLine(line.key, { title: e.target.value })
                      }
                    />
                  )}
                </TableCell>
                <TableCell className={PHONE_CELL}>
                  <Input
                    aria-label={t('shipments.form.lineQuantity')}
                    placeholder={t('shipments.form.lineQuantity')}
                    className={LINE_INPUT}
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      updateLine(line.key, { quantity: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell className={PHONE_CELL}>
                  <Input
                    aria-label={t('shipments.form.lineUnit')}
                    placeholder={t('shipments.form.lineUnit')}
                    className={LINE_INPUT}
                    value={line.unit}
                    onChange={(e) =>
                      updateLine(line.key, { unit: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell
                  className={cn(
                    PHONE_CELL,
                    'max-md:col-span-3 max-md:row-start-3',
                  )}
                >
                  <Input
                    aria-label={t('shipments.form.lineNote')}
                    placeholder={t('shipments.form.lineNote')}
                    className={LINE_INPUT}
                    value={line.note}
                    onChange={(e) =>
                      updateLine(line.key, { note: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell
                  className={cn(
                    PHONE_CELL,
                    'max-md:col-start-3 max-md:row-start-1',
                  )}
                >
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() =>
                      setLines((c) => c.filter((l) => l.key !== line.key))
                    }
                  >
                    {t('shipments.form.remove')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
    </div>
  )
}

/** The new-shipment form, and with `editing` the same form filled in from a shipment that has not arrived. */
function NewShipmentForm({
  onClose,
  onBack,
  editing,
}: {
  onClose: () => void
  onBack?: () => void
  editing?: { shipment: ShipmentRow; items: readonly ShipmentItem[] }
}) {
  const projects = useRecordModelProjects().data ?? []
  const shipment = editing?.shipment
  const manifestOpen = !shipment || shipment.status === 'draft'

  const {
    direction,
    setDirection,
    counterparty,
    setCounterparty,
    carrier,
    setCarrier,
    tracking,
    setTracking,
    expectedOn,
    setExpectedOn,
    projectId,
    setProjectId,
    notes,
    setNotes,
    lines,
    setLines,
  } = useShipmentFields(editing)

  const [picking, setPicking] = useState(false)
  const [interacted, setInteracted] = useState(false)
  const [noLines, setNoLines] = useState(false)

  const counterpartyError = counterparty.trim()
    ? null
    : t('shipments.form.counterpartyRequired')

  const save = useSaveShipment(shipment, onClose, () => ({
    counterparty: counterparty.trim(),
    carrier,
    trackingReference: tracking,
    expectedOn: expectedOn ?? '',
    notes,
    direction,
    projectId: projectId || null,
    lines,
    manifestOpen,
  }))

  function submit(send: boolean) {
    setInteracted(true)

    setNoLines(send && lines.length === 0)

    if (counterpartyError || save.isPending || (send && lines.length === 0))
      return
    save.mutate(send)
  }

  return (
    <>
      <CreateForm
        submitLabel={
          shipment
            ? t('shipments.form.saveChanges')
            : direction === 'outbound'
              ? t('shipments.form.saveAndSend')
              : t('shipments.form.saveAndExpect')
        }
        pendingLabel={t('shipments.form.saving')}
        pending={save.isPending}
        onCancel={shipment ? onBack : undefined}
        error={noLines ? t('shipments.form.linesRequired') : null}
        onSubmit={() => submit(!shipment)}
        secondary={
          shipment ? null : (
            <Button
              type="button"
              disabled={save.isPending}
              onClick={() => submit(false)}
            >
              {t('shipments.form.save')}
            </Button>
          )
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field
            label={
              direction === 'inbound'
                ? t('shipments.form.counterpartyInbound')
                : t('shipments.form.counterparty')
            }
            hint={t('shipments.form.counterpartyHint')}
            error={interacted ? counterpartyError : null}
            required
          >
            <Input
              value={counterparty}
              maxLength={200}
              autoFocus
              onChange={(e) => setCounterparty(e.target.value)}
            />
          </Field>
          <Field label={t('shipments.form.direction')}>
            <Select
              value={direction}
              disabled={Boolean(shipment)}
              onChange={(e) => setDirection(directionOf(e.target.value))}
            >
              <option value="outbound">
                {t('shipments.directions.outbound')}
              </option>
              <option value="inbound">
                {t('shipments.directions.inbound')}
              </option>
            </Select>
          </Field>
          <Field label={t('shipments.form.carrier')}>
            <Input
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
            />
          </Field>
          <Field label={t('shipments.form.tracking')}>
            <Input
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-1 text-label">
            <span className="font-medium text-fg">
              {t('shipments.form.expected')}
            </span>
            <DateField
              value={expectedOn}
              onChange={setExpectedOn}
              label={t('shipments.form.expected')}
              placeholder={t('shipments.form.pickDate')}
            />
          </div>
          {projects.length > 0 && !shipment ? (
            <Field label={t('shipments.form.project')}>
              <SearchableSelect
                noun="project"
                value={projectId}
                onValueChange={(value) => setProjectId(value)}
              >
                <option value="">{t('shipments.form.noProject')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </SearchableSelect>
            </Field>
          ) : null}
        </div>
        <Field label={t('shipments.form.notes')}>
          <Textarea
            rows={3}
            value={notes}
            maxLength={2000}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {manifestOpen ? (
          <ManifestEditor
            lines={lines}
            setLines={setLines}
            onPick={() => setPicking(true)}
          />
        ) : (
          <p className="m-0 text-label text-fg-muted">
            {t('shipments.form.manifestFixed')}
          </p>
        )}
      </CreateForm>
      <RecordPickerDialog
        open={picking}
        onOpenChange={setPicking}
        title={t('shipments.form.pickerTitle')}
        allowed={['Sample', 'Material']}
        multiple
        exclude={lines.flatMap((l) => (l.record_id ? [l.record_id] : []))}
        confirmLabel={(count) => t('shipments.form.pickerConfirm', { count })}
        onPick={(items) =>
          setLines((current) => [
            ...current,
            ...items.map((item) => ({
              ...blankLine(),
              record_id: item.id,
              identifier: item.identifier,
              title: item.name,
            })),
          ])
        }
      />
    </>
  )
}

/** Edit a shipment that has not arrived: the same form, filled in. */
export function EditShipmentDialog({
  shipment,
  items,
  open,
  onOpenChange,
}: {
  shipment: ShipmentRow
  items: readonly ShipmentItem[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(760px,calc(100vw-32px))]">
        <DialogHeader
          title={t('shipments.detail.editTitle', {
            reference: shipmentReference(shipment.number),
          })}
        />
        {open ? (
          <NewShipmentForm
            editing={{ shipment, items }}
            onBack={() => onOpenChange(false)}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
