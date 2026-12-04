import * as React from 'react'

import { LinkedText } from '#/components/ui/linked-text'
import type {
  RichTextHeadingNode,
  RichTextListNode,
  RichTextParagraphNode,
  RichTextPayload,
  RichTextTextNode,
} from './rich-text-data'

function renderText(node: RichTextTextNode, key: number): React.ReactNode {
  const plain = !(node.marks ?? []).some(
    (mark) => mark.type === 'link' || mark.type === 'code',
  )

  let child: React.ReactNode = plain ? (
    <LinkedText text={node.text} />
  ) : (
    node.text
  )

  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'bold':
        child = <strong>{child}</strong>
        break
      case 'italic':
        child = <em>{child}</em>
        break
      case 'code':
        child = (
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
            {child}
          </code>
        )
        break
      case 'subscript':
        child = <sub>{child}</sub>
        break
      case 'superscript':
        child = <sup>{child}</sup>
        break
      case 'link':
        child = (
          <a
            className="text-primary underline underline-offset-2"
            href={mark.attrs.href}
            rel={mark.attrs.rel ?? undefined}
            target={mark.attrs.target ?? undefined}
          >
            {child}
          </a>
        )
        break
    }
  }

  return <React.Fragment key={key}>{child}</React.Fragment>
}

function renderNode(
  node: RichTextHeadingNode | RichTextParagraphNode | RichTextListNode,
  key: number,
  anchorPrefix?: string,

  hidden = false,
): React.ReactNode {
  const hiddenClass = hidden ? 'hidden print:contents' : undefined

  if (node.type === 'paragraph') {
    return (
      <p key={key} className={hiddenClass}>
        {node.content?.map(renderText) ?? null}
      </p>
    )
  }

  if (node.type === 'heading') {
    const Tag = node.attrs.level === 2 ? 'h2' : 'h3'

    return (
      <Tag
        id={anchorPrefix ? `${anchorPrefix}-h${key}` : undefined}
        className={[
          'scroll-mt-28',
          node.attrs.level === 2
            ? 'font-display text-lg font-semibold leading-7 tracking-tight'
            : 'font-display text-base font-semibold leading-6 tracking-tight',

          hiddenClass,
        ]
          .filter(Boolean)
          .join(' ')}
        key={key}
      >
        {node.content?.map(renderText) ?? null}
      </Tag>
    )
  }

  const Tag = node.type === 'orderedList' ? 'ol' : 'ul'

  return (
    <Tag
      key={key}
      className={hiddenClass}
      start={node.type === 'orderedList' ? node.attrs?.start : undefined}
    >
      {node.content.map((item, itemIndex) => (
        <li key={itemIndex}>
          {item.content.map((child, childKey) => renderNode(child, childKey))}
        </li>
      ))}
    </Tag>
  )
}

export function RichTextContent({
  payload,
  className,
  anchorPrefix,
  hiddenNodeIndexes,
}: {
  payload: RichTextPayload
  className?: string

  anchorPrefix?: string

  hiddenNodeIndexes?: ReadonlySet<number>
}) {
  return (
    <div
      className={[
        'space-y-1.5 text-sm leading-6 text-foreground [&_ol]:list-decimal [&_ol]:space-y-0.5 [&_ol]:pl-5 [&_p]:min-h-[1.25rem] [&_ul]:list-disc [&_ul]:space-y-0.5 [&_ul]:pl-5',

        '[&>h2:not(:first-child)]:mt-6 [&>h3:not(:first-child)]:mt-4 [[data-block-type]_&>h2:first-child]:mt-6 [[data-block-type]_&>h3:first-child]:mt-4',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {payload.doc.content.map((node, key) =>
        renderNode(node, key, anchorPrefix, hiddenNodeIndexes?.has(key)),
      )}
    </div>
  )
}
