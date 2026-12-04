import { Button } from './button'
import { copyText } from './copy-text'
import type { CopyTextOptions } from './copy-text'

export { copyText } from './copy-text'

export type CopyButtonProps = Omit<
  React.ComponentProps<typeof Button>,
  'onClick' | 'icon' | 'value'
> & {
  readonly value: string | (() => string)

  readonly children?: React.ReactNode
}

function readCopyValue(value: string | (() => string)): string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `value` is the already-typed string-or-thunk prop contract; the thunk exists precisely so the browser value is read at click time, and there is no other way to tell the two members apart.
  return typeof value === 'function' ? value() : value
}

export function CopyButton({
  value,
  children,
  size = 'sm',
  variant = 'quiet',
  copiedMessage,
  failedMessage,
  ...props
}: CopyButtonProps & CopyTextOptions) {
  return (
    <Button
      size={size}
      variant={variant}
      icon="copy"
      data-slot="copy-button"
      onClick={() =>
        void copyText(readCopyValue(value), {
          copiedMessage,
          failedMessage,
        })
      }
      {...props}
    >
      {children}
    </Button>
  )
}
