import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { InputsEditor } from './inputs-editor'
import type { DatasetVersionChoice } from './pipelines-data'
import type { PipelineInput } from '#/lib/pipelines/config'
import { choose } from '../../../tests/unit/picker'

afterEach(cleanup)

const version = (
  id: string,
  dataset: { id: string; name: string },
  label: string,
): DatasetVersionChoice => ({
  id,
  label: `${dataset.name} — ${label}`,
  datasetId: dataset.id,
  datasetName: dataset.name,
  schemaId: `schema-${dataset.id}`,
  schemaName: dataset.name,
})

const readings = { id: 'ds-1', name: 'Plate readings, AMB-25' }
const doses = { id: 'ds-2', name: 'Doses' }

function show(starting: PipelineInput[]) {
  const onChange = vi.fn<(inputs: PipelineInput[]) => void>()

  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  })

  client.setQueryData(
    ['ui-port', 'pipelines', 'dataset-version-choices'],
    [
      version('v-2', readings, 'v2'),
      version('v-1', readings, 'v1'),
      version('v-3', doses, 'v1'),
    ],
  )

  function Editable() {
    const [inputs, setInputs] = useState(starting)

    return (
      <InputsEditor
        inputs={inputs}
        onChange={(next) => {
          onChange(next)
          setInputs(next)
        }}
      />
    )
  }

  render(
    <QueryClientProvider client={client}>
      <Editable />
    </QueryClientProvider>,
  )

  return onChange
}

describe('InputsEditor', () => {
  it('names an input after the dataset that is chosen', async () => {
    const user = userEvent.setup()
    const onChange = show([{ name: '', required: true }])

    await choose(user, 'Dataset for input 1', 'Plate readings, AMB-25')

    expect(onChange).toHaveBeenLastCalledWith([
      {
        name: 'plate_readings',
        required: true,
        datasetId: 'ds-1',
        schemaId: 'schema-ds-1',
      },
    ])
    expect(screen.getByText('Called plate_readings in steps')).toBeTruthy()
  })

  it('keeps a name that steps already read, and never repeats one', async () => {
    const user = userEvent.setup()

    const onChange = show([
      { name: 'doses', required: true },
      { name: '', required: true },
    ])

    await choose(user, 'Dataset for input 1', 'Plate readings, AMB-25')
    expect(onChange.mock.lastCall?.[0][0]?.name).toBe('doses')

    await choose(user, 'Dataset for input 2', 'Doses')
    expect(onChange.mock.lastCall?.[0][1]?.name).toBe('doses_2')
  })

  it('keeps focus in a name through typing and the removal of a sibling', () => {
    show([
      { name: 'source', required: true },
      { name: 'other', required: true },
    ])
    const name = screen.getByLabelText<HTMLInputElement>('Input 2 name')

    name.focus()
    fireEvent.change(name, { target: { value: 'readings' } })
    expect(screen.getByLabelText('Input 2 name')).toBe(name)
    fireEvent.click(screen.getByRole('button', { name: 'Remove input 1' }))

    expect(screen.getByLabelText('Input 1 name')).toBe(name)
    expect(document.activeElement).toBe(name)
  })

  it('says what a name may hold once one is wrong, not before', () => {
    show([{ name: 'readings', required: true }])
    expect(screen.queryByText(/starting with a letter/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Input 1 name'), {
      target: { value: 'Bad Name' },
    })
    expect(screen.getByText(/starting with a letter/)).toBeTruthy()
  })
})
