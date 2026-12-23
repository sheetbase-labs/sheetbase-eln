import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { t } from '#/copy'
import { usePhone } from '#/lib/use-phone'
import {
  MoreListActions,
  PHONE_FOLD_ACTIONS,
} from '#/components/inventory/list'
import { Checkbox } from '#/components/ui/checkbox'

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

  countClassName?: string
  actions?: React.ReactNode
  children?: React.ReactNode
  border?: boolean
  className?: string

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
            'text-title max-md:text-section',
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
        <div className="text-body text-fg-muted text-pretty">{children}</div>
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
      className={cn(
        'flex flex-col gap-8 px-4 py-6 max-md:pb-20 md:px-6',
        className,
      )}
      {...props}
    />
  )
}

export function CheckRow({
  title,
  body,
  checked,
  onCheckedChange,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  title: React.ReactNode
  body?: React.ReactNode
  'aria-label'?: string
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
        aria-label={ariaLabel}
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
