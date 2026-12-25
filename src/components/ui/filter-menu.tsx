import { z } from 'zod'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'

export type FilterMenuOption = string | { value: string; label: string }

const labelledOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
})

function isLabelledOption(
  option: FilterMenuOption,
): option is { value: string; label: string } {
  return labelledOptionSchema.safeParse(option).success
}

export function FilterMenu({
  label,
  value,
  options: rawOptions,
  onChange,
  anyLabel = 'any',
  text,
  phoneIcon,
  more,
  className,
}: {
  label: string
  value?: string
  options: FilterMenuOption[]
  onChange: (value: string | undefined) => void
  anyLabel?: string

  text?: string
  /** On a phone, show this icon alone, as Sort and Group do beside it. */
  phoneIcon?: IconName
  /** A last item for choices that did not fit in the menu. */
  more?: { label: string; onSelect: () => void }
  className?: string
}) {
  const options = rawOptions.map((o) =>
    isLabelledOption(o) ? o : { value: o, label: o },
  )

  const current = options.find((o) => o.value === value)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="quiet"
            size="sm"
            className={cn(
              current && 'bg-selection hover:bg-selection',
              phoneIcon && 'max-md:size-10 max-md:px-0',
              className,
            )}
          />
        }
      >
        {phoneIcon ? (
          <Icon name={phoneIcon} size={14} className="md:hidden" />
        ) : null}
        <span className={cn(phoneIcon && 'max-md:sr-only')}>
          {current
            ? `${label}: ${current.label}`
            : (text ?? `${label}: ${anyLabel}`)}
        </span>
        <Icon
          name="chevronDown"
          size={10}
          className={cn(phoneIcon && 'max-md:hidden')}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[360px] w-[220px] overflow-auto">
        <DropdownMenuItem
          icon={!current ? 'check' : undefined}
          className={!current ? undefined : 'pl-[30px]'}
          onClick={() => onChange(undefined)}
        >
          {anyLabel.charAt(0).toUpperCase() + anyLabel.slice(1)}
        </DropdownMenuItem>
        {options.map((o) => (
          <DropdownMenuItem
            key={o.value}
            icon={o.value === value ? 'check' : undefined}
            className={o.value === value ? undefined : 'pl-[30px]'}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </DropdownMenuItem>
        ))}
        {more ? (
          <DropdownMenuItem className="pl-[30px]" onClick={more.onSelect}>
            {more.label}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
