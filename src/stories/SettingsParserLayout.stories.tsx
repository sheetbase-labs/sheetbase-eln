import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ParserLayoutEditor } from '#/components/settings/parser-layout-editor'
import type { ParserLayout } from '#/lib/import/parser-layout'

const meta = {
  title: 'Settings/Parser layout',
  decorators: [
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function Editor({ initial }: { initial: ParserLayout }) {
  const [layout, setLayout] = useState(initial)

  return (
    <ParserLayoutEditor
      value={layout}
      onChange={setLayout}
      onUseColumns={() => undefined}
    />
  )
}

export const Empty: Story = {
  render: () => <Editor initial={{}} />,
}

export const TurbidimeterExport: Story = {
  render: () => (
    <Editor
      initial={{
        delimiter: 'semicolon',
        headerStartsWith: 'Sample',
        readDetails: true,
        units: 'header',
        decimalComma: true,
      }}
    />
  ),
}
