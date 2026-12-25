import * as React from 'react'
import { Icon } from '#/components/icons'
import { DayPicker } from 'react-day-picker'

import { buttonVariants } from '#/components/ui/button'
import { cn } from '#/lib/utils'

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      data-slot="calendar"
      showOutsideDays={showOutsideDays}
      weekStartsOn={1}
      className={cn('p-3', className)}
      classNames={{
        months: 'relative flex flex-col gap-4 sm:flex-row',
        month: 'space-y-4',
        month_caption: 'relative flex items-center justify-center pt-1',
        caption_label: 'text-sm font-medium',
        nav: 'flex items-center gap-1',
        button_previous: cn(
          buttonVariants({ variant: 'secondary', size: 'icon' }),
          'absolute left-1 top-0 z-10 size-7 bg-transparent p-0 opacity-70 hover:opacity-100',
        ),
        button_next: cn(
          buttonVariants({ variant: 'secondary', size: 'icon' }),
          'absolute right-1 top-0 z-10 size-7 bg-transparent p-0 opacity-70 hover:opacity-100',
        ),
        month_grid: 'w-full border-collapse space-y-1',
        weekdays: 'flex',
        weekday:
          'w-9 rounded-md text-[0.8rem] font-normal text-muted-foreground',
        week: 'mt-2 flex w-full',
        day: 'relative size-9 p-0 text-center text-sm focus-within:relative focus-within:z-20',
        day_button: cn(
          buttonVariants({ variant: 'quiet', size: 'icon' }),
          'size-9 p-0 font-normal aria-selected:opacity-100',
        ),
        range_end: 'day-range-end',
        selected:
          'rounded-md bg-primary text-primary-foreground [&>button]:text-primary-foreground [&>button]:hover:bg-transparent hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground',
        today: 'bg-accent text-accent-foreground',
        outside: 'day-outside text-muted-foreground opacity-50',
        disabled: 'text-muted-foreground opacity-50',
        range_middle:
          'aria-selected:bg-accent aria-selected:text-accent-foreground',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => {
          if (orientation === 'left')
            return <Icon name="chevronLeft" className="size-4" />

          if (orientation === 'right')
            return <Icon name="chevronRight" className="size-4" />

          if (orientation === 'up')
            return <Icon name="chevronUp" className="size-4" />

          return <Icon name="chevronDown" className="size-4" />
        },
      }}
      {...props}
    />
  )
}

export { Calendar }
