import type { DataClient } from './data-client'

export type RpcJson =
  string | number | boolean | null | RpcJson[] | { [key: string]: RpcJson }

export type RpcArgs = { [key: string]: RpcJson }

export interface RpcAction<TKind extends string = string> {
  kind: TKind

  rpc: string
  args: RpcArgs

  openHref: string | null
}

export interface RpcCardInfo<TTool extends string = string> {
  tool: TTool

  covers: readonly string[]

  words: readonly [apply: string, applying: string, applied: string]

  does: string
}

export function wordsKeyOf(tool: string): string {
  return tool.replace(/^sheetbase\./, '').replaceAll('.', '_')
}

export function isRpcActionOf<TKind extends string>(
  infos: ReadonlyArray<RpcCardInfo<TKind>>,
) {
  const kinds = new Set<string>(infos.map((info) => info.tool))

  return (action: { kind: string }): action is RpcAction<TKind> =>
    kinds.has(action.kind)
}

export async function runRpcAction(
  client: Pick<DataClient, 'rpc'>,
  infos: ReadonlyArray<RpcCardInfo>,
  action: RpcAction,
): Promise<{ openHref?: string } | undefined> {
  const info = infos.find((each) => each.tool === action.kind)

  if (!info?.covers.includes(action.rpc)) {
    throw new Error('This card cannot run that change.')
  }

  const result = await client.rpc<{ status?: string } | null>(
    action.rpc,
    action.args,
  )

  if (result?.status === 'deferred') {
    throw new Error('It needs choices first. Open it and decide them there.')
  }

  return action.openHref ? { openHref: action.openHref } : undefined
}

export function cardWordKeys<TTool extends string>(
  feature: string,
  infos: ReadonlyArray<RpcCardInfo<TTool>>,
): Record<TTool, string> {
  // SAFETY: built from the same tool list the type is taken from, so every tool has its key.
  return Object.fromEntries(
    infos.map((info) => [
      info.tool,
      `features.${feature}.cards.${wordsKeyOf(info.tool)}`,
    ]),
  ) as Record<TTool, string>
}

export function cardCopy(
  infos: ReadonlyArray<RpcCardInfo>,
): Record<string, { apply: string; applying: string; applied: string }> {
  return Object.fromEntries(
    infos.map(({ tool, words: [apply, applying, applied] }) => [
      wordsKeyOf(tool),
      { apply, applying, applied },
    ]),
  )
}
