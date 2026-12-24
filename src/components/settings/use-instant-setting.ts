import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'

// A settings control that answers at once. The cached data the screen draws
// from is changed before the server is asked, so a switch or choice moves on
// the click. When the server refuses, the old data is put back and the reason
// is shown in plain words.
//
// Not for access, roles, security or signing settings: those must not look
// applied before the server says they are. They keep a plain useMutation.
//
// Saves of one setting run in order. While any is still in flight nothing is
// fetched again, so a slow answer never draws an older value over a newer
// click; the fetch happens once, after the last one.

export interface InstantSettingOptions<TData, TInput, TResult> {
  // The cached query this setting is drawn from. Every query whose key starts
  // with this one is changed, so a list and a detail both follow.
  queryKey: QueryKey

  // The data as it will be once the save lands. Return a new value; leave
  // `data` alone. It is called once for each cached query under the key.
  apply: (data: TData, input: TInput) => TData

  save: (input: TInput) => Promise<TResult>

  // The reason shown when the server refuses.
  describeError: (error: Error) => string

  // After the server confirms: the toast, or anything else the save changes.
  onSaved?: (result: TResult, input: TInput) => void

  // Where the reason goes. A toast unless the caller says otherwise.
  report?: (message: string) => void

  // Other cached things the save changes on the server. They refresh after
  // the last save lands; the setting itself never waits for them.
  invalidates?: (input: TInput) => QueryKey[]
}

export function useInstantSetting<TData, TInput, TResult = unknown>(
  options: InstantSettingOptions<TData, TInput, TResult>,
) {
  const queryClient = useQueryClient()
  const mutationKey = ['instant-setting', ...options.queryKey]

  const mutation = useMutation({
    mutationKey,
    mutationFn: options.save,
    onMutate: async (input: TInput) => {
      await queryClient.cancelQueries({ queryKey: options.queryKey })

      const before = queryClient.getQueriesData<TData>({
        queryKey: options.queryKey,
      })

      for (const [key, data] of before)
        if (data !== undefined)
          queryClient.setQueryData<TData>(key, options.apply(data, input))

      return { before }
    },
    onSuccess: (result, input) => options.onSaved?.(result, input),
    onError: (error, _input, context) => {
      // Put the old data back only when nothing newer is waiting on it; the
      // fetch below shows the server's truth either way.
      if (queryClient.isMutating({ mutationKey }) <= 1)
        for (const [key, data] of context?.before ?? [])
          queryClient.setQueryData(key, data)

      ;(options.report ?? toast.error)(options.describeError(error))
    },
    onSettled: (_result, _error, input) => {
      if (queryClient.isMutating({ mutationKey }) > 1) return

      void queryClient.invalidateQueries({ queryKey: options.queryKey })

      for (const key of options.invalidates?.(input) ?? [])
        void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  return {
    // Stable between renders, so it is safe in a memoised column list.
    run: mutation.mutate,
    isPending: mutation.isPending,
  }
}
