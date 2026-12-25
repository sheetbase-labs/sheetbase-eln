import { t } from '#/copy'
import { Suspense, lazy, useState } from 'react'

import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { Skeleton } from '#/components/ui/skeleton'
import { formatDate } from '#/lib/format-date'
import { cn } from '#/lib/utils'

const loadCalendar = () =>
  import('#/components/ui/calendar').then((module) => ({
    default: module.Calendar,
  }))

const Calendar = lazy(loadCalendar)

function parseDay(day: string | undefined): Date | undefined {
  const match = day && /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)

  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : undefined
}

function toDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function DateField({
  value,
  onChange,
  label,
  placeholder = 'Any date',
  min,
  max,
  size = 'md',
  className,
}: {
  value: string | undefined
  onChange: (day: string | undefined) => void

  label: string
  placeholder?: string

  min?: string
  max?: string
  /** `sm` for a filter bar; a form keeps the default, as tall as an input. */
  size?: 'md' | 'sm'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = parseDay(value)
  const earliest = parseDay(min)
  const latest = parseDay(max)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            aria-label={label}
            onPointerEnter={() => void loadCalendar()}
            onFocus={() => void loadCalendar()}
            onPointerDown={() => void loadCalendar()}
            className={cn(
              'min-w-[116px] justify-between gap-2 px-2 font-normal',
              size === 'sm'
                ? 'h-[26px] text-label max-md:h-8'
                : 'h-[30px] w-full text-body max-md:h-10',
              !selected && 'text-fg-muted',
              className,
            )}
          />
        }
      >
        {selected ? formatDate(value) : placeholder}
        <Icon
          name="calendar"
          size={size === 'sm' ? 12 : 14}
          className="text-fg-muted"
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto"
        aria-label={label}
        initialFocus={false}
      >
        <Suspense
          fallback={<Skeleton className="m-3 h-[17.5rem] w-[15.75rem]" />}
        >
          <Calendar
            mode="single"
            autoFocus
            selected={selected}
            defaultMonth={selected ?? latest ?? earliest}
            disabled={[
              ...(earliest ? [{ before: earliest }] : []),
              ...(latest ? [{ after: latest }] : []),
            ]}
            onSelect={(date) => {
              onChange(date ? toDay(date) : undefined)
              setOpen(false)
            }}
          />
        </Suspense>
        {selected ? (
          <div className="flex justify-end border-t border-border-subtle p-1.5">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                onChange(undefined)
                setOpen(false)
              }}
            >
              {t('common.actions.clear')}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
