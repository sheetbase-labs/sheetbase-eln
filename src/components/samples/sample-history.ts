import type { SampleEvent } from '#/lib/samples'
import { formatDate, formatDay } from '#/lib/format-date'

const ACTION_LABELS = Object.fromEntries<string>(
  Object.entries({
    create: 'Registered',
    receive: 'Received',
    consume: 'Withdrew',
    transfer: 'Moved',
    edit: 'Edited',
    archive: 'Archived',
    restore: 'Restored',
    print: 'Printed label',
  }),
)

Object.setPrototypeOf(ACTION_LABELS, null)

export function sampleEventAction(operation: string): string {
  return ACTION_LABELS[operation] ?? operation.replace(/_/g, ' ')
}

export function sampleEventDetail(event: SampleEvent): string | null {
  if (event.notes) return event.notes

  if (event.fromLocation && event.toLocation) {
    return `${event.fromLocation} → ${event.toLocation}`
  }

  if (event.toLocation) return event.toLocation

  if (event.fromLocation) return event.fromLocation

  return null
}

export function sampleEventSummary(event: SampleEvent): string {
  const action = sampleEventAction(event.operation).toLowerCase()

  if (event.operation === 'transfer') {
    const to = event.toLocation ?? event.notes

    return to ? `moved to ${to}` : 'moved the sample'
  }

  if (event.quantityDelta == null) return action
  const unit = event.quantityUnit ? ` ${event.quantityUnit}` : ''

  return `${action} ${formatQuantity(Math.abs(event.quantityDelta))}${unit}`
}

function formatQuantity(value: number): string {
  return value.toLocaleString('en-GB', { maximumFractionDigits: 2 })
}

export function sampleEventChange(event: SampleEvent): string | null {
  if (event.quantityBefore == null || event.quantityAfter == null) return null
  const unit = event.quantityUnit ? ` ${event.quantityUnit}` : ''

  return `Volume ${formatQuantity(event.quantityBefore)} → ${formatQuantity(event.quantityAfter)}${unit}`
}

export function formatSampleEventTime(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return iso

  return formatDate(date, { year: false, time: true })
}

export function formatSampleEventDay(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return iso

  return formatDay(date)
}

export function formatSampleEventTimestamp(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return iso

  return formatDate(date, { time: true, zone: true })
}

export function formatSampleEventDayTime(iso: string): string {
  return formatSampleEventTime(iso)
}

export function formatSampleEventDateTime(iso: string): string {
  return formatSampleEventTimestamp(iso).replace(/ UTC$/, '')
}
