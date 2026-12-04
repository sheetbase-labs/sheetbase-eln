import { z } from 'zod'

import { isWriteScope, LAB_RPCS } from '../lab-api-surface'
import type { LabRpc } from '../lab-api-surface'
import { argumentSchema, summariseArguments } from '../mcp/lab'

export interface AppActionCheck {
  action: string
  rpc: LabRpc
  args: z.output<ReturnType<typeof argumentSchema>>

  writes: boolean

  summary: string
}

export type AppActionResult =
  ({ ok: true } & AppActionCheck) | { ok: false; message: string }

export function checkAppAction(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Host messages supply raw action names; the string/own-catalogue schema below rejects non-text and inherited or unknown actions before lookup.
  action: unknown,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Host arguments are untrusted and immediately decoded with the selected RPC's authoritative argumentSchema; invalid arguments never reach a call.
  input: unknown,
): AppActionResult {
  const name = z
    .string()
    .refine((value) => Object.hasOwn(LAB_RPCS, value))
    .safeParse(action)

  if (!name.success)
    return { ok: false, message: 'That is not an action Sheetbase offers.' }
  const rpc = LAB_RPCS[name.data]
  const parsed = argumentSchema(rpc).safeParse(input ?? {})

  if (!parsed.success) {
    const first = parsed.error.issues[0]
    const where = first.path.join('.') || 'arguments'

    return {
      ok: false,
      message: `Invalid arguments for ${name.data}: ${where}: ${first.message}.`,
    }
  }

  return {
    ok: true,
    action: name.data,
    rpc,
    args: parsed.data,
    writes: isWriteScope(rpc.scope),
    summary: `${rpc.summary}${summariseArguments(parsed.data)}`.slice(0, 500),
  }
}
