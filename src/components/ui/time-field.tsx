import { useState } from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'

import { DateField } from '#/components/ui/date-field'
import { Input } from '#/components/ui/input'
import {
  HALF_HOURS,
  halfHourOf,
  readClockTime,
  showClockTime,
} from '#/lib/clock-time'
import { useDisplayClock } from '#/lib/display-clock'
import { cn } from '#/lib/utils'
import { useFloatingBoundary } from '#/lib/visible-area'
import { t } from '#/copy'

/**
 * A time of day on the clock the lab chose in Settings. Type it any usual way
 * or pick a half hour. `value` is `HH:MM`, or empty.
 */
export function TimeField({
  value,
  onChange,
  label,
  disabled,
  className,
}: {
  value: string
  onChange: (time: string) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  const clock = useDisplayClock()
  const shown = showClockTime(value, clock)
  // What is being typed, until it is left or picked.
  const [typing, setTyping] = useState<string | null>(null)
  const times = HALF_HOURS.map((time) => showClockTime(time, clock))
  const sought = typing?.trim().toLowerCase()

  const offered =
    sought && sought !== shown.toLowerCase()
      ? times.filter((time) =>
          time.replace(/^0/, '').startsWith(sought.replace(/^0(?=\d)/, '')),
        )
      : times

  function keep(text: string) {
    const time = text.trim() ? readClockTime(text) : ''

    if (time !== null && time !== value) onChange(time)
  }

  return (
    <Autocomplete.Root
      items={offered}
      mode="none"
      value={typing ?? shown}
      onValueChange={(next) => {
        setTyping(next)

        // "9" may still become "930", so it waits for Enter or leaving.
        if (!next.trim() || /\d\D?\d\d|[ap]/i.test(next)) keep(next)
      }}
      openOnInputClick
      disabled={disabled}
    >
      <Autocomplete.Input
        render={<Input className={cn('num max-md:h-10', className)} />}
        aria-label={label}
        placeholder={showClockTime('09:00', clock)}
        onBlur={() => {
          if (typing !== null) keep(typing)
          setTyping(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && typing !== null) keep(typing)
        }}
      />
      <TimeList near={showClockTime(halfHourOf(value || '09:00'), clock)} />
    </Autocomplete.Root>
  )
}

function TimeList({ near }: { near: string }) {
  return (
    <Autocomplete.Portal>
      <Autocomplete.Positioner
        className="z-50 data-empty:hidden"
        align="start"
        sideOffset={4}
        {...useFloatingBoundary()}
      >
        <Autocomplete.Popup
          data-times
          className="max-h-[min(16rem,var(--available-height))] w-(--anchor-width) min-w-28 overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay outline-none"
        >
          <Autocomplete.List>
            {(time: string) => (
              <Autocomplete.Item
                key={time}
                ref={time === near ? showInList : undefined}
                value={time}
                className="num flex min-h-7 cursor-pointer items-center rounded-md px-2 text-body outline-none data-highlighted:bg-surface-hover max-md:min-h-11"
              >
                {time}
              </Autocomplete.Item>
            )}
          </Autocomplete.List>
        </Autocomplete.Popup>
      </Autocomplete.Positioner>
    </Autocomplete.Portal>
  )
}

/** Opens the list at the time that is set, not at midnight. */
function showInList(item: HTMLElement | null) {
  const list = item?.closest<HTMLElement>('[data-times]')

  if (item && list)
    list.scrollTop = item.offsetTop - list.clientHeight / 2 + item.offsetHeight
}

/** A day and a time together. `value` is `YYYY-MM-DDTHH:MM`, or empty. */
export function DateTimeField({
  value,
  onChange,
  label,
  defaultTime = '09:00',
}: {
  value: string
  onChange: (dateTime: string) => void
  label: string
  /** The time a day starts with when it is picked first. */
  defaultTime?: string
}) {
  const [day = '', clock = ''] = value.split('T')
  const time = clock.slice(0, 5)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
      <DateField
        value={day || undefined}
        label={label}
        placeholder={t('common.actions.pickDate')}
        onChange={(next) =>
          onChange(next ? `${next}T${time || defaultTime}` : '')
        }
      />
      <TimeField
        value={time}
        label={t('common.timeOf', { label })}
        disabled={!day}
        onChange={(next) => {
          if (next) onChange(`${day}T${next}`)
        }}
      />
    </div>
  )
}
