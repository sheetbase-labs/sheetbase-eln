import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { useEffect, useState } from 'react'

import { RegistryGrid } from './registry-grid'
import type { RegistryColumn } from './registry-grid'

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

interface Row {
  id: string
  name: string
}

const rows: Row[] = [
  { id: 'a', name: 'Alpha' },
  { id: 'b', name: 'Beta' },
]

afterEach(cleanup)

let mounts = 0

function Menu({ label }: { label: string }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    mounts += 1
  }, [])

  return (
    <span>
      <button type="button" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open ? <span role="menu">open</span> : null}
    </span>
  )
}

function Editor() {
  return <input aria-label="edit" />
}

function Harness({
  build,
  initial,
}: {
  build: (value: string) => RegistryColumn<Row>[]
  initial: string
}) {
  const [value, setValue] = useState(initial)

  // A new column list on every render, the way many callers write it.
  const columns = build(value)

  return (
    <>
      <button type="button" onClick={() => setValue((v) => `${v}!`)}>
        rerender
      </button>
      <RegistryGrid
        label="Rows"
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        selectable={false}
      />
    </>
  )
}

// Not a user click: that would move focus away from what the test is watching.
const rerender = () => fireEvent.click(screen.getByText('rerender'))

describe('RegistryGrid with columns rebuilt on every render', () => {
  it('keeps an open row menu open', async () => {
    mounts = 0

    render(
      <Harness
        initial="x"
        build={(value) => [
          { id: 'name', header: 'Name', cell: ({ row }) => row.original.name },
          { id: 'menu', header: 'Menu', cell: () => <Menu label={value} /> },
        ]}
      />,
    )

    const before = mounts
    await userEvent.click(screen.getAllByText('x')[0])
    expect(screen.getAllByRole('menu')).toHaveLength(1)

    rerender()
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(mounts).toBe(before)
  })

  it('keeps an inline edit focused with its text', async () => {
    render(
      <Harness
        initial="x"
        build={() => [{ id: 'name', header: 'Name', cell: () => <Editor /> }]}
      />,
    )

    const input = screen.getAllByLabelText('edit')[0]
    await userEvent.click(input)
    await userEvent.keyboard('draft')
    rerender()

    const after = screen.getAllByLabelText('edit')[0]
    expect(after).toBe(input)
    expect(document.activeElement).toBe(after)
    // SAFETY: The cell renders an input, and the identity check above proves this is it.
    expect((after as HTMLInputElement).value).toBe('draft')
  })

  it('still shows what a cell and a header close over', async () => {
    render(
      <Harness
        initial="v"
        build={(value) => [
          {
            id: 'name',
            header: () => `Name ${value}`,
            cell: ({ row }) => `${row.original.name} ${value}`,
          },
        ]}
      />,
    )

    expect(screen.getByText('Name v')).toBeTruthy()
    expect(screen.getByText('Alpha v')).toBeTruthy()
    rerender()
    expect(screen.getByText('Name v!')).toBeTruthy()
    expect(screen.getByText('Alpha v!')).toBeTruthy()
    expect(screen.queryByText('Alpha v')).toBeNull()
  })

  it('follows columns that are added, removed and reordered', async () => {
    mounts = 0

    const name: RegistryColumn<Row> = {
      id: 'name',
      header: 'Name',
      cell: ({ row }) => row.original.name,
    }

    const menu: RegistryColumn<Row> = {
      id: 'menu',
      header: 'Menu',
      cell: () => <Menu label="m" />,
    }

    const id: RegistryColumn<Row> = {
      id: 'id',
      header: 'Id',
      cell: ({ row }) => row.original.id,
    }

    const layouts = [[name], [name, menu], [id, menu, name], [menu], [id, name]]

    const { rerender: again } = render(<Grid columns={layouts[0]} />)

    const headers = () =>
      [...document.querySelectorAll('thead th')].map((th) => th.textContent)

    for (const layout of layouts.slice(1)) {
      again(<Grid columns={[...layout]} />)
      expect(headers()).toEqual(layout.map((column) => column.header))
    }

    // A column that stays where it is keeps its state when another is added.
    again(<Grid columns={[{ ...name }, { ...menu }]} />)
    await userEvent.click(screen.getAllByText('m')[0])
    again(<Grid columns={[{ ...name }, { ...menu }, { ...id }]} />)
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(headers()).toEqual(['Name', 'Menu', 'Id'])
  })

  it('follows an inline column builder that takes an argument', () => {
    const build = (minutes: string): RegistryColumn<Row>[] => [
      {
        id: 'name',
        header: 'Name',
        cell: ({ row }) => `${row.original.name} ${minutes}`,
      },
    ]

    const { rerender: again } = render(<Grid columns={build('5 min')} />)
    expect(screen.getByText('Alpha 5 min')).toBeTruthy()
    again(<Grid columns={build('10 min')} />)
    expect(screen.getByText('Alpha 10 min')).toBeTruthy()
    expect(screen.queryByText('Alpha 5 min')).toBeNull()
  })

  it('drops a hidden column and brings it back', async () => {
    const columns: RegistryColumn<Row>[] = [
      { id: 'name', header: 'Name', cell: ({ row }) => row.original.name },
      { id: 'id', header: 'Id', cell: ({ row }) => row.original.id },
    ]

    const { rerender: again } = render(<Grid columns={columns} />)
    again(<Grid columns={[columns[0]]} />)
    expect(screen.queryByText('Id')).toBeNull()
    await act(async () => again(<Grid columns={[...columns]} />))
    expect(screen.getByText('Id')).toBeTruthy()
  })
})

function Grid({ columns }: { columns: RegistryColumn<Row>[] }) {
  return (
    <RegistryGrid
      label="Rows"
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      selectable={false}
    />
  )
}
