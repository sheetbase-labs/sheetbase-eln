import * as React from 'react'
import { useRouter } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Field, Input } from '#/components/ui/input'
import { Progress } from '#/components/ui/progress'
import { Select } from '#/components/ui/select'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { TableBox } from '#/components/ui/table'
import { sanitizeSvg } from '#/lib/extensions/screens'
import type { ScreenNode } from '#/lib/extensions/screens'
import { cn } from '#/lib/utils'
import { CellDisplayView } from './cell-display'
import { TONE_CLASSES } from './tone'

export interface PluginValues {
  [name: string]: string | number | boolean | undefined
}

const GAP = { sm: 'gap-1.5', md: 'gap-3', lg: 'gap-5' } as const

const TEXT_TONE = {
  muted: 'text-fg-muted',
  success: 'text-success-text',
  danger: 'text-danger-text',
} as const

const PROGRESS_TONE = {
  neutral: 'neutral',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'accent',
} as const

type TableNode = Extract<ScreenNode, { type: 'table' }>

type TableNodeRow = TableNode['rows'][number] & { __row: string }

function ScreenTable({ node }: { node: TableNode }) {
  const columns = React.useMemo<RegistryColumn<TableNodeRow>[]>(
    () =>
      node.columns.map((column) => ({
        id: column.key,
        header: column.label,
        accessorFn: (row: TableNodeRow) => row[column.key] ?? '',
        meta:
          column.align === 'end'
            ? { headerClassName: 'text-right', cellClassName: 'text-right' }
            : undefined,
        cell: ({ row }) => (
          <span className={column.align === 'end' ? 'num' : undefined}>
            {row.original[column.key] === null
              ? ''
              : String(row.original[column.key])}
          </span>
        ),
      })),
    [node.columns],
  )

  const rows = React.useMemo(
    () => node.rows.map((row, index) => ({ ...row, __row: String(index) })),
    [node.rows],
  )

  return (
    <TableBox>
      <RegistryGrid
        label={node.columns.map((column) => column.label).join(', ')}
        rows={rows}
        columns={columns}
        getRowId={(row) => row.__row}
        selectable={false}
      />
    </TableBox>
  )
}

function initialValues(node: ScreenNode): PluginValues {
  const out: PluginValues = {}

  const visit = (n: ScreenNode) => {
    if (n.type === 'input')
      out[n.name] =
        n.value ??
        (n.kind === 'checkbox'
          ? false
          : n.kind === 'select'
            ? (n.options?.[0]?.value ?? '')
            : '')

    if (n.type === 'stack' || n.type === 'form') n.children.forEach(visit)
  }

  visit(node)

  return out
}

export function PluginView({
  view,
  busy,
  onEvent,
}: {
  view: ScreenNode
  busy?: boolean
  onEvent?: (action: string, values: PluginValues) => void
}) {
  const [values, setValues] = React.useState<PluginValues>(() =>
    initialValues(view),
  )

  React.useEffect(() => {
    const next = initialValues(view)

    setValues((previous) =>
      Object.fromEntries(
        Object.entries(next).map(([key, value]) => [
          key,
          key in previous ? previous[key] : value,
        ]),
      ),
    )
  }, [view])
  const send = (action: string) => onEvent?.(action, values)

  return (
    <div data-slot="plugin-view" className="flex min-w-0 flex-col gap-3">
      <Node
        node={view}
        values={values}
        setValue={(name, value) =>
          setValues((previous) => ({ ...previous, [name]: value }))
        }
        busy={busy === true}
        send={send}
      />
    </div>
  )
}

type NodeContext = {
  values: PluginValues
  setValue: (name: string, value: string | number | boolean) => void
  busy: boolean
  send: (action: string) => void
}

function nodeKeys(nodes: readonly ScreenNode[]): string[] {
  const seen = new Map<string, number>()

  return nodes.map((node) => {
    const base = JSON.stringify(node)
    const occurrence = seen.get(base) ?? 0

    seen.set(base, occurrence + 1)

    return `${base}#${occurrence}`
  })
}

function Node({ node, ...ctx }: { node: ScreenNode } & NodeContext) {
  if (node.type === 'stack') return <StackNode node={node} {...ctx} />

  if (node.type === 'form') return <FormNode node={node} {...ctx} />

  return <LeafNode node={node} {...ctx} />
}

function StackNode({
  node,
  ...ctx
}: { node: Extract<ScreenNode, { type: 'stack' }> } & NodeContext) {
  const keys = nodeKeys(node.children)

  return (
    <div
      className={cn(
        'flex min-w-0',
        node.direction === 'row' ? 'flex-row flex-wrap items-end' : 'flex-col',
        GAP[node.gap ?? 'md'],
      )}
    >
      {node.children.map((child, i) => (
        <Node key={keys[i]} node={child} {...ctx} />
      ))}
    </div>
  )
}

function FormNode({
  node,
  ...ctx
}: { node: Extract<ScreenNode, { type: 'form' }> } & NodeContext) {
  const keys = nodeKeys(node.children)

  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      action={() => ctx.send(node.submit.action)}
    >
      {node.children.map((child, i) => (
        <Node key={keys[i]} node={child} {...ctx} />
      ))}
      <Button
        type="submit"
        variant="primary"
        disabled={ctx.busy}
        className="w-fit"
      >
        {node.submit.label}
      </Button>
    </form>
  )
}

function LeafNode({
  node,
  ...ctx
}: {
  node: Exclude<ScreenNode, { type: 'stack' | 'form' }>
} & NodeContext) {
  switch (node.type) {
    case 'heading':
      return <HeadingNode node={node} />
    case 'text':
      return <TextNode node={node} />
    case 'stat':
      return <StatNode node={node} />
    case 'badge':
      return <BadgeNode node={node} />
    case 'bar':
      return <BarNode node={node} />
    case 'sparkline':
      return <SparklineNode node={node} />
    case 'table':
      return <ScreenTable node={node} />
    case 'svg':
      return <SvgNode node={node} />
    case 'input':
      return <InputNode node={node} {...ctx} />
    case 'button':
      return <ButtonNode node={node} {...ctx} />
    case 'link':
      return <LinkNode node={node} />
    case 'divider':
      return <DividerNode />
  }
}

function HeadingNode({
  node,
}: {
  node: Extract<ScreenNode, { type: 'heading' }>
}) {
  const Tag = node.level === 3 ? 'h4' : node.level === 1 ? 'h2' : 'h3'

  const className =
    node.level === 3
      ? 'm-0 text-body font-semibold text-fg'
      : node.level === 1
        ? 'm-0 text-title font-semibold text-fg'
        : 'm-0 text-section text-fg'

  return <Tag className={className}>{node.text}</Tag>
}

function TextNode({ node }: { node: Extract<ScreenNode, { type: 'text' }> }) {
  return (
    <p
      className={cn(
        'm-0 whitespace-pre-wrap text-body text-fg',
        node.tone && TEXT_TONE[node.tone],
      )}
    >
      {node.text}
    </p>
  )
}

function StatNode({ node }: { node: Extract<ScreenNode, { type: 'stat' }> }) {
  return (
    <div className="flex flex-col">
      <span className="text-label text-fg-muted">{node.label}</span>
      <span
        className={cn(
          'text-title font-semibold tabular-nums text-fg',
          node.tone === 'danger' && 'text-danger-text',
          node.tone === 'success' && 'text-success-text',
          node.tone === 'warning' && 'text-warning-text',
        )}
      >
        {node.value}
        {node.unit ? (
          <span className="ml-1 text-body font-normal text-fg-muted">
            {node.unit}
          </span>
        ) : null}
      </span>
    </div>
  )
}

function BadgeNode({ node }: { node: Extract<ScreenNode, { type: 'badge' }> }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center rounded-sm px-1.5 py-px text-[11px] font-medium',
        TONE_CLASSES[node.tone ?? 'neutral'],
      )}
    >
      {node.text}
    </span>
  )
}

function BarNode({ node }: { node: Extract<ScreenNode, { type: 'bar' }> }) {
  return (
    <div className="flex flex-col gap-1">
      {node.label ? (
        <span className="text-label text-fg-muted">{node.label}</span>
      ) : null}
      <Progress
        label={node.label ?? String(node.value)}
        value={node.value}
        max={node.max ?? 100}
        tone={PROGRESS_TONE[node.tone ?? 'info']}
      />
    </div>
  )
}

function SparklineNode({
  node,
}: {
  node: Extract<ScreenNode, { type: 'sparkline' }>
}) {
  return (
    <CellDisplayView
      spec={{ kind: 'sparkline', tone: node.tone }}
      value={node.values}
    />
  )
}

function SvgNode({ node }: { node: Extract<ScreenNode, { type: 'svg' }> }) {
  const clean = sanitizeSvg(node.svg)

  if (!clean) return null

  return (
    <div
      role="img"
      aria-label={node.title}
      className="max-w-full overflow-auto [&>svg]:h-auto [&>svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  )
}

function ButtonNode({
  node,
  ...ctx
}: { node: Extract<ScreenNode, { type: 'button' }> } & NodeContext) {
  return (
    <Button
      type="button"
      variant={node.variant ?? 'secondary'}
      disabled={ctx.busy}
      onClick={() => ctx.send(node.action)}
      className="w-fit"
    >
      {node.label}
    </Button>
  )
}

function LinkNode({ node }: { node: Extract<ScreenNode, { type: 'link' }> }) {
  return <InternalLink to={node.to}>{node.text}</InternalLink>
}

function DividerNode() {
  return <hr className="m-0 border-0 border-t border-border" />
}

function InternalLink({
  to,
  children,
}: {
  to: string
  children: React.ReactNode
}) {
  const router = useRouter()

  return (
    <a
      href={to}
      className="w-fit text-link"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        void router.navigate({ href: to })
      }}
    >
      {children}
    </a>
  )
}

function InputNode({
  node,
  values,
  setValue,
}: { node: Extract<ScreenNode, { type: 'input' }> } & NodeContext) {
  const value = values[node.name]

  if (node.kind === 'checkbox')
    return (
      <label className="flex items-center gap-2 text-body text-fg">
        <Checkbox
          checked={value === true}
          onCheckedChange={(next) => setValue(node.name, next === true)}
        />
        {node.label}
      </label>
    )

  return (
    <Field label={node.label} hint={node.help} required={node.required}>
      {node.kind === 'select' ? (
        <Select
          value={String(value ?? '')}
          onChange={(event) => setValue(node.name, event.target.value)}
        >
          {node.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          type={
            node.kind === 'number'
              ? 'number'
              : node.kind === 'date'
                ? 'date'
                : 'text'
          }
          step={node.kind === 'number' ? 'any' : undefined}
          required={node.required}
          value={String(value ?? '')}
          onChange={(event) =>
            setValue(
              node.name,
              node.kind === 'number' && event.target.value !== ''
                ? Number(event.target.value)
                : event.target.value,
            )
          }
        />
      )}
    </Field>
  )
}
