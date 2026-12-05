import { z } from 'zod'
import { toJson } from '#/lib/json'

import type { DataClient } from './data-client'

export type RpcArgument =
  | string
  | number
  | boolean
  | null
  | readonly RpcArgument[]
  | { readonly [key: string]: RpcArgument }

export interface RpcCardAction<TKind extends string = string> {
  kind: TKind
  params: { readonly [name: string]: RpcArgument }
  openHref: string | null
}

export type RpcTable<TKind extends string> = Readonly<
  Record<TKind, { readonly rpc: string }>
>

export function rpcActionGuard<TKind extends string>(
  table: RpcTable<TKind>,
): (action: { kind: string }) => action is RpcCardAction<TKind> {
  const kinds = new Set<string>(Object.keys(table))

  return (action): action is RpcCardAction<TKind> => kinds.has(action.kind)
}

const jsonObject = z.record(z.string(), z.json())

export async function runRpcCard<TKind extends string>(
  client: Pick<DataClient, 'rpc'>,
  table: RpcTable<TKind>,
  action: RpcCardAction<TKind>,
): Promise<{ openHref: string } | undefined> {
  await client.rpc(
    table[action.kind].rpc,
    jsonObject.parse(toJson(action.params)),
  )

  return action.openHref ? { openHref: action.openHref } : undefined
}

export const cardWords = {
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
}
