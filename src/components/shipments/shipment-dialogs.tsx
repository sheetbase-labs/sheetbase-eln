import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useRecordModelProjects } from '#/components/models/models-data'
import { RecordPickerDialog } from '#/components/record-picker/record-picker'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { DateField } from '#/components/ui/date-field'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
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
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  cancelShipment,
  createShipment,
  fetchShipmentItems,
  markShipmentInTransit,
  messageOf,
  receiveShipment,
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

import { shipmentStatusLabel, shipmentTone } from './shipments-shared'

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
      <DialogContent className="w-[min(760px,calc(100vw-32px))]">
        <DialogHeader title={t('shipments.form.title')} />
        {open ? <NewShipmentForm onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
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
        <Table aria-label={t('shipments.form.manifest')}>
          <TableHeader>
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
          <TableBody empty={t('shipments.form.emptyManifest')} colSpan={5}>
            {lines.map((line) => (
              <TableRow key={line.key}>
                <TableCell>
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
                      value={line.title}
                      onChange={(e) =>
                        updateLine(line.key, { title: e.target.value })
                      }
                    />
                  )}
                </TableCell>
                <TableCell>
                  <Input
                    aria-label={t('shipments.form.lineQuantity')}
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      updateLine(line.key, { quantity: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell>
                  <Input
                    aria-label={t('shipments.form.lineUnit')}
                    value={line.unit}
                    onChange={(e) =>
                      updateLine(line.key, { unit: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell>
                  <Input
                    aria-label={t('shipments.form.lineNote')}
                    value={line.note}
                    onChange={(e) =>
                      updateLine(line.key, { note: e.target.value })
                    }
                  />
                </TableCell>
                <TableCell>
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

function ShipmentFormFooter({
  editing,
  onBack,
  saving,
  canSend,
  outbound,
  submit,
}: {
  editing: boolean
  onBack?: () => void
  saving: boolean
  canSend: boolean
  outbound: boolean
  submit: (send: boolean) => void
}) {
  return (
    <DialogFooter>
      {editing ? (
        <Button variant="quiet" onClick={onBack}>
          {t('shipments.form.cancel')}
        </Button>
      ) : (
        <DialogClose render={<Button variant="quiet" />}>
          {t('shipments.form.cancel')}
        </DialogClose>
      )}
      {editing ? (
        <Button
          variant="primary"
          disabled={saving}
          onClick={() => submit(false)}
        >
          {saving
            ? t('shipments.form.saving')
            : t('shipments.form.saveChanges')}
        </Button>
      ) : (
        <>
          <Button disabled={saving} onClick={() => submit(false)}>
            {saving ? t('shipments.form.saving') : t('shipments.form.save')}
          </Button>
          <Button
            variant="primary"
            disabled={saving || !canSend}
            onClick={() => submit(true)}
          >
            {outbound
              ? t('shipments.form.saveAndSend')
              : t('shipments.form.saveAndExpect')}
          </Button>
        </>
      )}
    </DialogFooter>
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

    if (counterpartyError || save.isPending) return
    save.mutate(send)
  }

  return (
    <>
      <DialogBody>
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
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
                onChange={(e) => {
                  setCounterparty(e.target.value)
                  setInteracted(true)
                }}
              />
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
            <Input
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
        </div>
      </DialogBody>
      <ShipmentFormFooter
        editing={Boolean(shipment)}
        onBack={onBack}
        saving={save.isPending}
        canSend={lines.length > 0}
        outbound={direction === 'outbound'}
        submit={submit}
      />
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

export function ShipmentDialog({
  shipment,
  canWrite,
  onClose,
}: {
  shipment: ShipmentRow | null
  canWrite: boolean
  onClose: () => void
}) {
  return (
    <Dialog
      open={shipment !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="w-[min(720px,calc(100vw-32px))]">
        <DialogHeader
          title={t('shipments.detail.title', {
            reference: shipment ? shipmentReference(shipment.number) : '',
          })}
        />
        {shipment ? (
          <ShipmentDetail
            key={shipment.id}
            shipment={shipment}
            canWrite={canWrite}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ShipmentFacts({ shipment }: { shipment: ShipmentRow }) {
  const facts: Array<[string, string]> = [
    [t('shipments.detail.with'), shipment.counterparty],
    [t('shipments.detail.carrier'), shipment.carrier ?? ''],
    [t('shipments.detail.tracking'), shipment.tracking_reference ?? ''],
    [
      t('shipments.detail.shipped'),
      shipment.shipped_on ? formatDate(shipment.shipped_on) : '',
    ],
    [
      t('shipments.detail.expected'),
      shipment.expected_on ? formatDate(shipment.expected_on) : '',
    ],
    [
      shipment.direction === 'outbound'
        ? t('shipments.detail.delivered')
        : t('shipments.detail.receivedOn'),
      shipment.received_at
        ? formatDate(shipment.received_at, { time: true })
        : '',
    ],
    [t('shipments.detail.condition'), shipment.condition_note ?? ''],
    [t('shipments.detail.notes'), shipment.notes ?? ''],
    [t('shipments.detail.cancelReason'), shipment.cancel_reason ?? ''],
  ].filter((row): row is [string, string] => row[1] !== '')

  return (
    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="m-0">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ShipmentItemRow({
  item,
  receiving,
  arrived,
  note,
  onArrived,
  onNote,
}: {
  item: ShipmentItem
  receiving: boolean
  arrived: boolean
  note: string
  onArrived: (arrived: boolean) => void
  onNote: (note: string) => void
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="flex items-baseline gap-2">
          {item.identifier ? (
            <span className="mono text-fg-muted">{item.identifier}</span>
          ) : null}
          <span className="truncate">{item.title}</span>
        </span>
      </TableCell>
      <TableCell className="text-fg-muted">{item.kind ?? ''}</TableCell>
      <TableCell>
        {item.quantity != null
          ? `${Number(item.quantity)} ${item.unit ?? ''}`.trim()
          : ''}
      </TableCell>
      <TableCell className="text-fg-muted">{item.note ?? ''}</TableCell>
      <TableCell>
        {receiving ? (
          <span className="flex items-center gap-2">
            <Checkbox
              aria-label={t('shipments.detail.arrived')}
              checked={arrived}
              onCheckedChange={(checked) => onArrived(checked === true)}
            />
            <Input
              aria-label={t('shipments.detail.columns.note')}
              value={note}
              onChange={(e) => onNote(e.target.value)}
            />
          </span>
        ) : item.received === null ? (
          ''
        ) : item.received ? (
          <Status tone="ok">{t('shipments.detail.arrived')}</Status>
        ) : (
          <Status tone="bad">
            {item.received_note
              ? `${t('shipments.detail.missing')}: ${item.received_note}`
              : t('shipments.detail.missing')}
          </Status>
        )}
      </TableCell>
    </TableRow>
  )
}

function ShipmentManifest({
  items,
  loading,
  receiving,
  arrived,
  lineNotes,
  onArrived,
  onNote,
}: {
  items: ShipmentItem[]
  loading: boolean
  receiving: boolean
  arrived: Record<string, boolean>
  lineNotes: Record<string, string>
  onArrived: (itemId: string, arrived: boolean) => void
  onNote: (itemId: string, note: string) => void
}) {
  return (
    <TableBox>
      <Table aria-label={t('shipments.detail.manifest')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('shipments.detail.columns.item')}</TableHead>
            <TableHead>{t('shipments.detail.columns.kind')}</TableHead>
            <TableHead>{t('shipments.detail.columns.amount')}</TableHead>
            <TableHead>{t('shipments.detail.columns.note')}</TableHead>
            <TableHead>{t('shipments.detail.columns.arrived')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody
          loading={loading}
          empty={t('shipments.form.emptyManifest')}
          colSpan={5}
        >
          {items.map((item) => (
            <ShipmentItemRow
              key={item.id}
              item={item}
              receiving={receiving}
              arrived={arrived[item.id] ?? true}
              note={lineNotes[item.id] ?? ''}
              onArrived={(next) => onArrived(item.id, next)}
              onNote={(next) => onNote(item.id, next)}
            />
          ))}
        </TableBody>
      </Table>
    </TableBox>
  )
}

function CloseShipmentAction() {
  return (
    <DialogClose render={<Button variant="quiet" />}>
      {t('shipments.detail.close')}
    </DialogClose>
  )
}

function CancelConfirmActions({
  pending,
  onKeep,
  onConfirm,
}: {
  pending: boolean
  onKeep: () => void
  onConfirm: () => void
}) {
  return (
    <DialogFooter>
      <Button variant="quiet" onClick={onKeep}>
        {t('shipments.detail.keep')}
      </Button>
      <Button variant="danger" disabled={pending} onClick={onConfirm}>
        {t('shipments.detail.confirmCancel')}
      </Button>
    </DialogFooter>
  )
}

function ReceiveConfirmActions({
  pending,
  itemsPending,
  onCancel,
  onConfirm,
}: {
  pending: boolean
  itemsPending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <DialogFooter>
      <Button variant="quiet" onClick={onCancel}>
        {t('shipments.form.cancel')}
      </Button>
      <Button
        variant="primary"
        disabled={pending || itemsPending}
        onClick={onConfirm}
      >
        {t('shipments.detail.confirmReceive')}
      </Button>
    </DialogFooter>
  )
}

function ShipmentActions({
  shipment,
  sendPending,
  onStartCancel,
  onStartReceive,
  onSend,
  onEdit,
}: {
  shipment: ShipmentRow
  sendPending: boolean
  onStartCancel: () => void
  onStartReceive: () => void
  onSend: () => void
  onEdit: () => void
}) {
  const outbound = shipment.direction === 'outbound'

  return (
    <>
      <Button variant="quiet" onClick={onStartCancel}>
        {t('shipments.detail.cancelShipment')}
      </Button>
      <Button variant="quiet" onClick={onEdit}>
        {t('shipments.detail.edit')}
      </Button>
      <span className="flex-1" />
      <CloseShipmentAction />
      {shipment.status === 'draft' ? (
        <Button variant="primary" disabled={sendPending} onClick={onSend}>
          {outbound
            ? t('shipments.detail.markInTransit')
            : t('shipments.detail.markOnItsWay')}
        </Button>
      ) : (
        <Button variant="primary" onClick={onStartReceive}>
          {outbound
            ? t('shipments.detail.deliver')
            : t('shipments.detail.receive')}
        </Button>
      )}
    </>
  )
}

function ShipmentFooter({
  shipment,
  canWrite,
  cancelling,
  receiving,
  cancelPending,
  receivePending,
  itemsPending,
  sendPending,
  onStartCancel,
  onStopCancel,
  onConfirmCancel,
  onStartReceive,
  onStopReceive,
  onConfirmReceive,
  onSend,
  onEdit,
}: {
  shipment: ShipmentRow
  canWrite: boolean
  cancelling: boolean
  receiving: boolean
  cancelPending: boolean
  receivePending: boolean
  itemsPending: boolean
  sendPending: boolean
  onStartCancel: () => void
  onStopCancel: () => void
  onConfirmCancel: () => void
  onStartReceive: () => void
  onStopReceive: () => void
  onConfirmReceive: () => void
  onSend: () => void
  onEdit: () => void
}) {
  const canMove =
    canWrite &&
    (shipment.status === 'draft' || shipment.status === 'in_transit')

  if (!canMove) {
    return (
      <DialogFooter>
        <CloseShipmentAction />
      </DialogFooter>
    )
  }

  if (cancelling) {
    return (
      <CancelConfirmActions
        pending={cancelPending}
        onKeep={onStopCancel}
        onConfirm={onConfirmCancel}
      />
    )
  }

  if (receiving) {
    return (
      <ReceiveConfirmActions
        pending={receivePending}
        itemsPending={itemsPending}
        onCancel={onStopReceive}
        onConfirm={onConfirmReceive}
      />
    )
  }

  return (
    <DialogFooter>
      <ShipmentActions
        shipment={shipment}
        sendPending={sendPending}
        onStartCancel={onStartCancel}
        onStartReceive={onStartReceive}
        onSend={onSend}
        onEdit={onEdit}
      />
    </DialogFooter>
  )
}

function ShipmentDetail({
  shipment,
  canWrite,
  onClose,
}: {
  shipment: ShipmentRow
  canWrite: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()

  const items = useQuery({
    queryKey: shipmentKeys.items(shipment.id),
    queryFn: () => fetchShipmentItems(client, shipment.id),
    staleTime: 5_000,
  })

  const [editing, setEditing] = useState(false)
  const [receiving, setReceiving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [arrived, setArrived] = useState<Record<string, boolean>>({})
  const [lineNotes, setLineNotes] = useState<Record<string, string>>({})
  const [condition, setCondition] = useState('')
  const [reason, setReason] = useState('')

  function done() {
    void queryClient.invalidateQueries({ queryKey: shipmentKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['work-items'] })
    toast.success(t('shipments.detail.saved'))
    onClose()
  }

  const failed = (e: Error) =>
    toast.error(messageOf(e, t('shipments.detail.couldNotSave')))

  const send = useMutation({
    mutationFn: () =>
      markShipmentInTransit(client, {
        shipmentId: shipment.id,
        shippedOn: '',
        carrier: '',
        trackingReference: '',
        expectedOn: '',
      }),
    onSuccess: done,
    onError: failed,
  })

  const receive = useMutation({
    mutationFn: () =>
      receiveShipment(client, {
        shipmentId: shipment.id,
        results: (items.data ?? []).map((item) => ({
          item_id: item.id,
          received: arrived[item.id] ?? true,
          note: (lineNotes[item.id] ?? '').trim() || null,
        })),
        conditionNote: condition,
      }),
    onSuccess: done,
    onError: failed,
  })

  const cancel = useMutation({
    mutationFn: () => cancelShipment(client, shipment.id, reason),
    onSuccess: done,
    onError: failed,
  })

  if (editing && items.data) {
    return (
      <NewShipmentForm
        editing={{ shipment, items: items.data }}
        onBack={() => setEditing(false)}
        onClose={onClose}
      />
    )
  }

  return (
    <>
      <DialogBody>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Status tone={shipmentTone(shipment.status)}>
              {shipmentStatusLabel(shipment)}
            </Status>
            <span className="text-label text-fg-muted">
              {t(`shipments.directions.${shipment.direction}`)}
            </span>
          </div>
          <ShipmentFacts shipment={shipment} />
          <ShipmentManifest
            items={items.data ?? []}
            loading={items.isPending}
            receiving={receiving}
            arrived={arrived}
            lineNotes={lineNotes}
            onArrived={(itemId, next) =>
              setArrived((current) => ({ ...current, [itemId]: next }))
            }
            onNote={(itemId, note) =>
              setLineNotes((current) => ({ ...current, [itemId]: note }))
            }
          />
          {receiving ? (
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
          ) : null}
          {cancelling ? (
            <Field label={t('shipments.detail.cancelWhy')}>
              <Input
                value={reason}
                maxLength={2000}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          ) : null}
        </div>
      </DialogBody>
      <ShipmentFooter
        shipment={shipment}
        canWrite={canWrite}
        cancelling={cancelling}
        receiving={receiving}
        cancelPending={cancel.isPending}
        receivePending={receive.isPending}
        itemsPending={items.isPending}
        sendPending={send.isPending}
        onStartCancel={() => setCancelling(true)}
        onStopCancel={() => setCancelling(false)}
        onConfirmCancel={() => cancel.mutate()}
        onStartReceive={() => setReceiving(true)}
        onStopReceive={() => setReceiving(false)}
        onConfirmReceive={() => receive.mutate()}
        onSend={() => send.mutate()}
        onEdit={() => setEditing(true)}
      />
    </>
  )
}
