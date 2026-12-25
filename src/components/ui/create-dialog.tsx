import { useRef } from 'react'
import type { ReactNode, SubmitEvent } from 'react'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { t } from '#/copy'

const WIDTH = {
  md: 'w-[min(520px,calc(100vw-32px))]',
  lg: 'w-[min(760px,calc(100vw-32px))]',
  xl: 'w-[min(860px,calc(100vw-32px))]',
} as const

/**
 * The one form for making something new. The name comes first, a star marks
 * what must be filled in, and nothing marks what may be left out. The blue
 * button can always be pressed: when something is missing, `onSubmit` shows it
 * on the field (`Field error`) and the first such field gets the cursor.
 */
export function CreateDialog({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  trigger,
  children,
  ...form
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  size?: keyof typeof WIDTH
  trigger?: ReactNode
} & CreateFormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <CreateDialogContent size={size}>
        <DialogHeader title={title} description={description} />
        <CreateForm {...form}>{children}</CreateForm>
      </CreateDialogContent>
    </Dialog>
  )
}

export function CreateDialogContent({
  size = 'md',
  children,
}: {
  size?: keyof typeof WIDTH
  children: ReactNode
}) {
  return <DialogContent className={WIDTH[size]}>{children}</DialogContent>
}

interface CreateFormProps {
  children: ReactNode
  /** Checks the fields, then saves. Called on the button and on Enter. */
  onSubmit: () => void
  submitLabel: string
  /** Shown on the button while `pending`. */
  pendingLabel?: string
  pending?: boolean
  /** Nothing can be made here at all, such as with no project to put it in. */
  blocked?: boolean
  /** What the save said, when it belongs to no single field. */
  error?: ReactNode
  /** Another way to finish, to the left of the blue button. */
  secondary?: ReactNode
  /** Leaves the form some other way than closing the dialog. */
  onCancel?: () => void
}

/** The fields and buttons of a `CreateDialog`, for a dialog that keeps its own shell. */
export function CreateForm({
  children,
  onSubmit,
  submitLabel,
  pendingLabel,
  pending = false,
  blocked = false,
  error,
  secondary,
  onCancel,
}: CreateFormProps) {
  const form = useRef<HTMLFormElement>(null)

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()

    // A picker opened from a field is drawn elsewhere on the page, but its own
    // form still reports here.
    if (event.target !== event.currentTarget || pending || blocked) return
    onSubmit()
    requestAnimationFrame(() => focusFirstProblem(form.current))
  }

  return (
    <form
      ref={form}
      noValidate
      className="flex min-h-0 flex-1 flex-col max-md:[&_[data-slot=input]]:h-10"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        event.currentTarget.requestSubmit()
      }}
    >
      <DialogBody>
        {children}
        {error ? (
          <p role="alert" className="m-0 text-label text-danger-text">
            {error}
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        {onCancel ? (
          <Button type="button" onClick={onCancel}>
            {t('common.actions.cancel')}
          </Button>
        ) : (
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
        )}
        {secondary}
        <Button type="submit" variant="primary" disabled={pending || blocked}>
          {pending ? (pendingLabel ?? submitLabel) : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

function focusFirstProblem(form: HTMLFormElement | null) {
  form
    ?.querySelector<HTMLElement>(
      '[data-invalid] :is(input, textarea, select, button)',
    )
    ?.focus()
}
