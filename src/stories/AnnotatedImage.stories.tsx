import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  AnnotatedImage,
  AnnotationMarks,
} from '#/components/notebook/annotated-image'
import type { ImageAnnotation } from '#/lib/image-annotations'

import { GEL } from './gel-fixture'

const annotations: ImageAnnotation[] = [
  { id: 'l1', kind: 'lane', x: 0.15, text: 'Ladder', color: 'yellow' },
  { id: 'l2', kind: 'lane', x: 0.3, text: 'Input', color: 'white' },
  { id: 'l3', kind: 'lane', x: 0.45, text: 'Flow-through', color: 'cyan' },
  {
    id: 'a1',
    kind: 'arrow',
    x1: 0.62,
    y1: 0.2,
    x2: 0.72,
    y2: 0.42,
    color: 'red',
  },
  {
    id: 't1',
    kind: 'label',
    x: 0.5,
    y: 0.14,
    text: 'Cleaved band',
    color: 'red',
  },
]

const meta = {
  title: 'Notebook/Annotated image',
  component: AnnotatedImage,
  tags: ['autodocs'],
  args: { src: GEL, alt: 'Agarose gel', annotations },
} satisfies Meta<typeof AnnotatedImage>

export default meta

type Story = StoryObj<typeof meta>

export const Annotated: Story = {}

export const Plain: Story = { args: { annotations: [] } }

export const LanesOnly: Story = {
  args: { annotations: annotations.filter((a) => a.kind === 'lane') },
}

export const MarksLayer: Story = {
  render: () => (
    <svg
      viewBox="0 0 560 320"
      className="w-[560px] max-w-full rounded-md border bg-surface-muted"
    >
      <AnnotationMarks annotations={annotations} size={{ w: 560, h: 320 }} />
    </svg>
  ),
}
