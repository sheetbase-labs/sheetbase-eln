import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../features/define'

export type RpcParam =
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | readonly number[]
  | Readonly<Record<string, string>>
  | Readonly<Record<string, boolean>>

export interface RpcCardAction<TKind extends string = string> {
  kind: TKind
  params: Readonly<Record<string, RpcParam>>

  openHref: string | null
}

export async function runRpcAction<TKind extends string>(
  client: Pick<DataClient, 'rpc'>,
  rpcs: Readonly<Record<TKind, string>>,
  action: RpcCardAction<TKind>,
): Promise<FeatureActionResult | undefined> {
  await client.rpc(rpcs[action.kind], { ...action.params })

  return action.openHref ? { openHref: action.openHref } : undefined
}
