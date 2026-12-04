import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, userEvent, within } from 'storybook/test'

import { FileDrop } from '#/components/ui/file-drop'

const CSV = new File(['sample,value\nA,1.2\n'], 'plate-01.csv', {
  type: 'text/csv',
})

async function pick(canvasElement: HTMLElement, file: File = CSV) {
  const canvas = within(canvasElement)
  await userEvent.upload(await canvas.findByLabelText('Laboratory file'), file)
}

function drop(canvasElement: HTMLElement, file: File) {
  const transfer = new DataTransfer()
  transfer.items.add(file)
  const zone = canvasElement.querySelector('[data-slot="file-drop"]')

  if (!zone) throw new Error('no drop target')
  zone.dispatchEvent(
    new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    }),
  )
}

const meta = {
  title: 'UI/FileDrop',
  component: FileDrop,
  tags: ['autodocs'],
  args: {
    label: 'Laboratory file',
    inputLabel: 'Laboratory file',
    hint: 'CSV, TSV, Excel, JSON or plain text, stored unchanged with its SHA-256 hash.',
    accept: '.csv,.tsv,.txt,.json,.xlsx',
    onFile: () => {},
    className: 'max-w-[420px]',
  },
} satisfies Meta<typeof FileDrop>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Uploading: Story = {
  args: { onFile: () => new Promise<void>(() => {}) },
  play: async ({ canvasElement }) => {
    await pick(canvasElement)
    await expect(
      within(canvasElement).getByRole('progressbar'),
    ).toBeInTheDocument()
  },
}

export const Uploaded: Story = {
  args: { onFile: async () => {} },
  play: async ({ canvasElement }) => {
    await pick(canvasElement)
    await expect(
      await within(canvasElement).findByText('Uploaded'),
    ).toBeInTheDocument()
  },
}

export const Refused: Story = {
  args: {
    validate: () => ({
      ok: false,
      message:
        'Files of type "application/pdf" are not allowed. Upload CSV, TSV, Excel, JSON or plain text.',
    }),
  },
  play: async ({ canvasElement }) => {
    drop(
      canvasElement,
      new File(['%PDF-1.7'], 'instrument-export.pdf', {
        type: 'application/pdf',
      }),
    )
    await expect(
      await within(canvasElement).findByText(/not allowed/),
    ).toBeInTheDocument()
  },
}

export const Failed: Story = {
  args: {
    onFile: async () => {
      throw new Error('The file store refused this file.')
    },
  },
  play: async ({ canvasElement }) => {
    await pick(canvasElement)

    const retry = await within(canvasElement).findByRole('button', {
      name: 'Retry plate-01.csv',
    })

    await expect(
      within(canvasElement).getByText('The file store refused this file.'),
    ).toBeInTheDocument()
    await expect(retry).toBeInTheDocument()
  },
}
