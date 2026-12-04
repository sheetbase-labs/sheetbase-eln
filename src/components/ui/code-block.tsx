import { CopyButton } from './copy-button'
import { codeText } from './code-text'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

export { codeText } from './code-text'

const MAX_HEIGHT = {
  sm: 'max-h-40',
  md: 'max-h-48',
  lg: 'max-h-60',
} as const

export interface CodeBlockProps {
  readonly code: string

  readonly language?: string

  readonly label: string

  readonly maxHeight?: keyof typeof MAX_HEIGHT

  readonly copyable?: boolean
  readonly className?: string
}

export function CodeBlock({
  code,
  language,
  label,
  maxHeight,
  copyable = true,
  className,
}: CodeBlockProps) {
  const text = codeText(code)
  const empty = text.trim().length === 0
  const header = Boolean(language) || (copyable && !empty)

  return (
    <div
      data-slot="code-block"
      className={cn('flex flex-col gap-1', className)}
    >
      {header ? (
        <div className="flex items-center gap-2">
          {language ? (
            <span
              data-slot="code-language"
              className="mono text-[10px] tracking-[.02em] text-fg-muted uppercase"
            >
              {language}
            </span>
          ) : null}
          {copyable && !empty ? (
            <CopyButton value={text} className="ml-auto">
              {t('common.actions.copy')}
            </CopyButton>
          ) : null}
        </div>
      ) : null}
      {empty ? (
        <p
          data-slot="code-block-empty"
          className="m-0 rounded-md border border-dashed border-border-strong bg-surface p-3 text-caption text-fg-muted"
        >
          {t('settings.uiKit.codeBlock.emptyStatement')}
        </p>
      ) : (
        <pre
          data-slot="code-block-pre"
          tabIndex={0}
          role="group"
          aria-label={label}
          className={cn(
            'm-0 overflow-auto rounded-md border border-border bg-surface p-3 text-caption whitespace-pre focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
            maxHeight ? MAX_HEIGHT[maxHeight] : null,
          )}
        >
          <code className="mono">{text}</code>
        </pre>
      )}
    </div>
  )
}
