import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import type { VariantProps } from 'class-variance-authority'
import { cn } from '#/lib/utils'
import {
  CATEGORY_NAMES,
  fileTypeVariants,
  labelText,
  resolveFileType,
} from './file-type-data'
import type {
  FileTypeCategory,
  FileTypeName,
  ResolvedFileType,
} from './file-type-data'

const STROKE = { vectorEffect: 'non-scaling-stroke' } as const

const GLYPHS: Partial<Record<FileTypeCategory, ReactNode>> = {
  document: <path {...STROKE} d="M8 12h8M8 15h5.5M8 18h7" />,
  spreadsheet: (
    <>
      <rect {...STROKE} x="7.5" y="11" width="9" height="8" rx="1" />
      <path {...STROKE} d="M7.5 14.5h9M11 11v8" />
    </>
  ),
  presentation: (
    <>
      <rect {...STROKE} x="7" y="11" width="10" height="5.5" rx="1" />
      <path {...STROKE} d="m9.5 19.5 2.5-3 2.5 3" />
    </>
  ),
  image: (
    <>
      <path {...STROKE} d="m7 19.5 3.5-5.5 2.75 3.75 1.25-1.75 2.5 3.5Z" />
      <circle {...STROKE} cx="14.25" cy="12" r="1.25" />
    </>
  ),
  video: <path {...STROKE} d="M9.5 11v8l7-4Z" />,
  audio: (
    <>
      <path {...STROKE} d="M12.5 18v-7l3 1.5" />
      <circle {...STROKE} cx="10.75" cy="18" r="1.75" />
    </>
  ),
  code: <path {...STROKE} d="m10 12-3 3 3 3m4-6 3 3-3 3" />,
  archive: (
    <>
      <rect {...STROKE} x="7" y="11" width="10" height="3" rx="0.75" />
      <path
        {...STROKE}
        d="M8 14v4.5a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V14M11 16.5h2"
      />
    </>
  ),
  design: (
    <>
      <circle {...STROKE} cx="10.5" cy="13" r="2.5" />
      <rect {...STROKE} x="12" y="14.5" width="5" height="5" rx="1" />
    </>
  ),
  executable: (
    <>
      <rect {...STROKE} x="7.5" y="10.75" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="13" y="10.75" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="7.5" y="16.25" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="13" y="16.25" width="3.5" height="3.5" rx="0.75" />
    </>
  ),
  font: <path {...STROKE} d="M8.5 12.5V11h7v1.5M12 11v8m-1.5 0h3" />,
  folder: (
    <path
      {...STROKE}
      d="M7 12a1 1 0 0 1 1-1h2.25a1 1 0 0 1 .8.4l.9 1.1H16a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1Z"
    />
  ),
}

const PAGE_PATH =
  'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7.586a2 2 0 0 1 1.414.586l4.414 4.414A2 2 0 0 1 20 8.414V20a2 2 0 0 1-2 2Z'

const FOLD_PATH = 'M14 2v5a1 1 0 0 0 1 1h5'

const FLAP_PATH =
  'M13.586 2a2 2 0 0 1 1.414.586l4.414 4.414A2 2 0 0 1 20 8.414V8h-5a1 1 0 0 1-1-1V2Z'

const PAGE_PATH_SQUARE = 'M4 22V2h10l6 6v14Z'
const FOLD_PATH_SQUARE = 'M14 2v6h6'
const FLAP_PATH_SQUARE = 'M14 2l6 6h-6Z'
const ROUND = '[display:var(--file-type-round,inline)]'
const SQUARE = '[display:var(--file-type-square,none)]'

type FileTypeVariant = 'outline' | 'solid' | 'light' | 'mono'

const MONO = 'text-muted-foreground [--file-type-foreground:var(--background)]'

const PAGE_CLASS: Record<FileTypeVariant, string> = {
  outline: 'fill-transparent stroke-(color:--file-type-outline)',
  light: 'fill-muted stroke-(color:--file-type-outline)',
  solid:
    'fill-[var(--file-type-fill,currentColor)] stroke-[var(--file-type-fill,currentColor)]',
  mono: 'fill-transparent stroke-(color:--file-type-outline)',
}

const FOLD_CLASS: Record<FileTypeVariant, string> = {
  outline: 'stroke-(color:--file-type-outline)',
  light: 'stroke-(color:--file-type-outline)',
  solid: 'stroke-white/45',
  mono: 'stroke-(color:--file-type-outline)',
}

const GLYPH_CLASS: Record<FileTypeVariant, string> = {
  outline: 'dark:text-[color-mix(in_oklab,currentColor_70%,white)]',
  light: 'dark:text-[color-mix(in_oklab,currentColor_70%,white)]',
  solid: 'text-[color:var(--file-type-glyph,var(--file-type-foreground))]',
  mono: '',
}

const LABEL_TEXT_CLASS: Record<FileTypeVariant, string> = {
  outline: 'text-(color:--file-type-foreground)',
  light: 'text-(color:--file-type-foreground)',
  solid:
    'max-w-[calc(200cqw/3)] text-[color:var(--file-type-glyph,var(--file-type-foreground))]',
  mono: 'text-(color:--file-type-foreground)',
}

const LABEL_CLASS: Record<FileTypeVariant, string> = {
  outline: 'bg-current',
  light: 'bg-current',
  solid:
    'left-1/6 w-2/3 px-[3cqw] text-[length:min(20.5cqw,calc(65.6cqw/(var(--file-type-chars)*0.8)))] @max-[21px]:px-0 @max-[21px]:text-[length:min(32.5cqw,5.8px,calc(66cqw/(var(--file-type-chars)*0.9)))]',
  mono: 'bg-current',
}

type FileTypeProps = Omit<ComponentProps<'span'>, 'children'> & {
  type?: FileTypeName | (string & {})

  variant?: FileTypeVariant

  size?: VariantProps<typeof fileTypeVariants>['size']

  label?: ReactNode

  glyph?: boolean

  icon?: ReactNode

  labelClassName?: string
}

type LabelStyle = CSSProperties & { '--file-type-chars': number }

function isDrawn(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false
}

function fileTypeName(resolved: ResolvedFileType, label: ReactNode): string {
  const spelled = resolved.label ? resolved.type.toUpperCase() : undefined

  const typeName = spelled
    ? `${spelled} file`
    : CATEGORY_NAMES[resolved.category]

  const customLabel = labelText(label) ?? ''
  const custom = customLabel.toUpperCase()

  return custom && custom !== resolved.label && custom !== spelled
    ? `${customLabel}, ${typeName}`
    : typeName
}

function FileTypePage({
  variant,
  glyph,
}: {
  variant: FileTypeVariant
  glyph: ReactNode
}) {
  return (
    <svg
      data-slot="file-type-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(
        'absolute inset-0 size-full overflow-visible [stroke-width:var(--file-type-stroke,max(1px,2.5cqw))] [--file-type-outline:var(--file-type-border,color-mix(in_oklab,var(--muted-foreground)_40%,transparent))] @max-[21px]:[--file-type-outline:var(--file-type-border,color-mix(in_oklab,var(--muted-foreground)_65%,transparent))]',
        '[--file-type-round:inline]',
        '[--file-type-square:none]',
      )}
    >
      <path
        {...STROKE}
        d={PAGE_PATH}
        className={cn(PAGE_CLASS[variant], ROUND)}
      />
      <path
        {...STROKE}
        d={PAGE_PATH_SQUARE}
        strokeLinejoin="miter"
        className={cn(PAGE_CLASS[variant], SQUARE)}
      />
      {variant === 'solid' ? (
        <>
          <path
            d={FLAP_PATH}
            className={cn('fill-white/30 stroke-none', ROUND)}
          />
          <path
            d={FLAP_PATH_SQUARE}
            className={cn('fill-white/30 stroke-none', SQUARE)}
          />
        </>
      ) : null}
      <path
        {...STROKE}
        d={FOLD_PATH}
        className={cn(FOLD_CLASS[variant], ROUND)}
      />
      <path
        {...STROKE}
        d={FOLD_PATH_SQUARE}
        strokeLinejoin="miter"
        className={cn(FOLD_CLASS[variant], SQUARE)}
      />
      {glyph ? (
        <g
          data-slot="file-type-glyph"
          stroke="currentColor"
          className={cn(
            'origin-[12px_15px] scale-75 @max-[21px]:scale-100',
            GLYPH_CLASS[variant],
          )}
        >
          {glyph}
        </g>
      ) : null}
    </svg>
  )
}

function FileTypeLabel({
  variant,
  text,
  labelClassName,
}: {
  variant: FileTypeVariant
  text: ReactNode
  labelClassName?: string
}) {
  const style: LabelStyle = {
    '--file-type-chars': labelText(text)?.length ?? 4,
  }

  return (
    <span
      data-slot="file-type-label"
      style={style}
      className={cn(
        'absolute top-(--file-type-label-y) left-[5%] flex h-(--file-type-label-h) max-w-[95%] items-center justify-center overflow-hidden rounded-[var(--file-type-radius,var(--file-type-label-radius,10cqw))] px-[var(--file-type-label-px,7cqw)] font-medium whitespace-nowrap',
        'text-[length:min(24cqw,calc((95cqw-2*var(--file-type-label-px,7cqw))/(var(--file-type-chars)*0.72)))] [--file-type-label-h:35%] [--file-type-label-y:45%]',
        'supports-[margin:round(1cap,1px)]:mt-[calc(round(nearest,calc(var(--file-type-label-y)+(var(--file-type-label-h)+1cap)/2),1px)-var(--file-type-label-y)-(var(--file-type-label-h)+1cap)/2)]',
        '@max-[21px]:px-[4cqw] @max-[21px]:text-[length:min(32.5cqw,5.8px,calc(87cqw/(var(--file-type-chars)*0.88)))] @max-[21px]:font-semibold @max-[21px]:[--file-type-label-h:45%] @max-[21px]:[--file-type-label-y:40%]',
        '[--file-type-label-radius:10cqw]',
        '[--file-type-label-px:7cqw]',
        LABEL_CLASS[variant],
        labelClassName,
      )}
    >
      <span
        className={cn(
          'max-w-[min(95cqw,calc(100%+2*max(0px,var(--file-type-label-px,7cqw)-7cqw)))] shrink-0 truncate py-[0.25em] [text-box:trim-both_cap_alphabetic] @max-[21px]:max-w-full',
          LABEL_TEXT_CLASS[variant],
        )}
      >
        {text}
      </span>
    </span>
  )
}

function FileType({
  type,
  variant = 'outline',
  size = 'default',
  label,
  glyph,
  icon,
  labelClassName,
  className,
  ...props
}: FileTypeProps) {
  const resolved = resolveFileType(type)

  const text = label !== undefined ? label : resolved.label
  const hasText = text !== undefined && text !== null && text !== ''
  const hasIcon = isDrawn(icon)
  const showLabel = hasText && !glyph && !hasIcon
  const glyphNode = showLabel || hasIcon ? null : GLYPHS[resolved.category]

  return (
    <span
      role="img"
      aria-label={fileTypeName(resolved, label)}
      data-slot="file-type"
      data-type={resolved.type}
      data-category={resolved.category}
      data-variant={variant}
      data-size={size}
      className={cn(
        fileTypeVariants({ size }),
        variant === 'mono' ? MONO : resolved.color,
        className,
      )}
      {...props}
    >
      <FileTypePage variant={variant} glyph={glyphNode} />
      {hasIcon ? (
        <span
          data-slot="file-type-custom-icon"
          aria-hidden="true"
          className={cn(
            'absolute top-[62.5%] left-1/2 flex size-[37.5cqw] -translate-1/2 items-center justify-center @max-[21px]:size-[50cqw] [&>svg]:size-full',
            GLYPH_CLASS[variant],
          )}
        >
          {icon}
        </span>
      ) : null}
      {showLabel ? (
        <FileTypeLabel
          variant={variant}
          text={text}
          labelClassName={labelClassName}
        />
      ) : null}
    </span>
  )
}

export { FileType, type FileTypeProps, type FileTypeVariant }

export type { FileTypeCategory, FileTypeName } from './file-type-data'
