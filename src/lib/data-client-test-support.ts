import type { DataClient } from './data-client'

type StubbedCalls = {
  list?: (...args: Parameters<DataClient['list']>) => Promise<readonly object[]>
  rpc?: (...args: Parameters<DataClient['rpc']>) => Promise<object | null>
  insert?: (...args: Parameters<DataClient['insert']>) => Promise<object | null>
  patch?: (
    ...args: Parameters<DataClient['patch']>
  ) => Promise<readonly object[]>
}

export function dataClientTestDouble(calls: StubbedCalls = {}): DataClient {
  const unstubbed = (method: keyof DataClient) => () => {
    throw new Error(`DataClient.${method} is not stubbed by this test`)
  }

  return {
    list: async <T>(resource: string, query?: string): Promise<T[]> =>
      // SAFETY: A test double answers with exactly the fixture rows its test wrote; the caller's row type is that test's own claim about them, and this transport never inspects a row.
      ((await calls.list?.(resource, query)) ?? []) as T[],
    count: unstubbed('count'),
    rpc: async <T>(
      name: string,
      args: Parameters<DataClient['rpc']>[1],
      options?: { changeReason?: string },
    ): Promise<T> => {
      const forwarded: Parameters<DataClient['rpc']> =
        options === undefined ? [name, args] : [name, args, options]

      // SAFETY: The test's own stub decides what this call answers; the caller's result type is the test's claim about the value it handed back.
      return ((await calls.rpc?.(...forwarded)) ?? {}) as T
    },
    insert: async <T>(
      resource: string,
      row: Parameters<DataClient['insert']>[1],
    ): Promise<T> =>
      // SAFETY: The test's own stub decides what this call answers; the caller's result type is the test's claim about the value it handed back.
      ((await calls.insert?.(resource, row)) ?? {}) as T,
    patch: async <T>(
      resource: string,
      query: string,
      row: Parameters<DataClient['patch']>[2],
    ): Promise<T[]> =>
      // SAFETY: A test double answers with exactly the fixture rows its test wrote; the caller's row type is that test's own claim about them.
      ((await calls.patch?.(resource, query, row)) ?? []) as T[],
    remove: unstubbed('remove'),
  }
}
