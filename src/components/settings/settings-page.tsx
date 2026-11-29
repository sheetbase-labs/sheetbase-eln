import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { t } from '#/copy'
import { usePhone } from '#/lib/use-phone'
import {
  MoreListActions,
  PHONE_FOLD_ACTIONS,
} from '#/components/inventory/list'

// UI port (roadmap-4/ui-app3): the header and body chrome every settings page
// shares; the section nav lives in the settings layout route.
export function SettingsHeader({
  title,
  count,
  countClassName,
  actions,
  children,
  border = true,
  className,
  phoneActions = 'top',
}: {
  title: React.ReactNode
  count?: React.ReactNode
  /** Extra classes for the count, e.g. `max-md:hidden` where it is said elsewhere. */
  countClassName?: string
  actions?: React.ReactNode
  children?: React.ReactNode
  border?: boolean
  className?: string
  /**
   * Where the actions sit on a phone. A form's Save belongs under the thumb,
   * after the fields it saves, not above them: `bottom` pins it to the foot of
   * the screen there, clear of the assistant button.
   */
  phoneActions?: 'top' | 'bottom' | 'fold'
}) {
  const phone = usePhone()

  return (
    <header
      className={cn(
        'flex flex-col gap-1 px-4 pb-4 pt-5 md:px-6',
        border && 'border-b border-border',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-h-7 flex-wrap items-center gap-x-2 gap-y-2',
          phoneActions === 'fold' && 'max-md:min-h-10 max-md:flex-nowrap',
        )}
      >
        <h1
          className={cn(
            'text-title max-md:text-[18px] max-md:leading-6',
            phoneActions === 'fold' && 'max-md:min-w-0 max-md:truncate',
          )}
        >
          {title}
        </h1>
        {count != null ? (
          <span className={cn('num text-body text-fg-muted', countClassName)}>
            {count}
          </span>
        ) : null}
        <span className="flex-1" />
        {actions ? (
          <div
            data-settings-actions={phoneActions}
            className={cn(
              'flex shrink-0 flex-wrap items-center gap-2',
              phoneActions === 'fold'
                ? PHONE_FOLD_ACTIONS
                : 'max-md:basis-full',
              phoneActions === 'bottom' &&
                'max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:flex-nowrap max-md:border-t max-md:border-border max-md:bg-surface max-md:py-3 max-md:pb-[calc(12px+env(safe-area-inset-bottom))] max-md:pl-[76px] max-md:pr-4 max-md:[&>*]:flex-1',
            )}
          >
            {actions}
          </div>
        ) : null}
        {actions && phone && phoneActions === 'fold' ? (
          <MoreListActions>{actions}</MoreListActions>
        ) : null}
      </div>
      {children ? (
        <div className="max-w-[72ch] text-body text-fg-muted text-pretty">
          {children}
        </div>
      ) : null}
    </header>
  )
}

export function SettingsBody({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-settings-body
      className={cn('flex flex-col gap-8 px-4 py-6 md:px-6', className)}
      {...props}
    />
  )
}

// The design system's .check: a checkbox, its label and one muted line on the
// consequence.
export function CheckRow({
  title,
  body,
  checked,
  onCheckedChange,
  disabled,
  className,
}: {
  title: React.ReactNode
  body?: React.ReactNode
  checked: boolean
  onCheckedChange: (v: boolean) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2 text-body',
        disabled && 'cursor-default',
        className,
      )}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v)}
        disabled={disabled}
        className="mt-px"
      />
      <span className="min-w-0">
        <span className="block">{title}</span>
        {body ? (
          <span className="mt-0.5 block text-label text-fg-muted">{body}</span>
        ) : null}
      </span>
    </label>
  )
}

/**
 * The save bar of a settings form: it stays at the bottom of the page, next to
 * the fields it saves, and only appears once something has changed. `disabled`
 * covers a change that cannot be saved yet (a field that fails its check).
 */
export function SettingsSaveBar({
  dirty,
  pending,
  disabled = false,
  onSave,
}: {
  dirty: boolean
  pending: boolean
  disabled?: boolean
  onSave: () => void
}) {
  if (!dirty && !pending) return null

  return (
    <div
      role="region"
      aria-label={t('settings.page.unsavedChangesAria')}
      className="sticky bottom-0 z-10 -mx-4 -mb-6 mt-2 flex items-center gap-3 border-t border-border bg-surface px-4 py-3 md:-mx-6 md:px-6"
    >
      <span className="text-label text-fg-muted">
        {t('settings.page.unsavedChanges')}
      </span>
      <span className="flex-1" />
      <Button variant="primary" onClick={onSave} disabled={pending || disabled}>
        {pending ? t('common.states.saving') : t('common.actions.saveChanges')}
      </Button>
    </div>
  )
}
