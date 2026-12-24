import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useInstantSetting } from '#/components/settings/use-instant-setting'

interface Setting {
  enabled: boolean
}

const KEY = ['setting', 'ws']

afterEach(cleanup)

function setup(save: (enabled: boolean) => Promise<object>) {
  const queryClient = new QueryClient()
  queryClient.setQueryData<Setting>(KEY, { enabled: false })

  const report = vi.fn()
  const refetch = vi.spyOn(queryClient, 'invalidateQueries')

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  const { result } = renderHook(
    () =>
      useInstantSetting<Setting, boolean>({
        queryKey: KEY,
        apply: (data, enabled) => ({ ...data, enabled }),
        save,
        describeError: (error) => `Not saved: ${error.message}`,
        report,
      }),
    { wrapper },
  )

  return { queryClient, result, report, refetch }
}

describe('useInstantSetting', () => {
  it('shows the new value before the server answers', async () => {
    let answer: () => void = () => undefined

    const save = () =>
      new Promise<object>((resolve) => (answer = () => resolve({})))

    const { queryClient, result } = setup(save)

    act(() => result.current.run(true))

    await waitFor(() =>
      expect(queryClient.getQueryData<Setting>(KEY)?.enabled).toBe(true),
    )

    await act(async () => answer())
  })

  it('puts the old value back and says why when the server refuses', async () => {
    const { queryClient, result, report } = setup(() =>
      Promise.reject(new Error('needs an admin')),
    )

    act(() => result.current.run(true))

    await waitFor(() =>
      expect(report).toHaveBeenCalledWith('Not saved: needs an admin'),
    )
    expect(queryClient.getQueryData<Setting>(KEY)?.enabled).toBe(false)
  })

  it('does not fetch again until the last of quick saves has landed', async () => {
    const answers: Array<() => void> = []

    const { result, refetch } = setup(
      () => new Promise<object>((resolve) => answers.push(() => resolve({}))),
    )

    act(() => {
      result.current.run(true)
      result.current.run(false)
    })
    await waitFor(() => expect(answers).toHaveLength(2))

    await act(async () => answers[0]())
    expect(refetch).not.toHaveBeenCalled()

    await act(async () => answers[1]())
    await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: KEY }))
  })
})
