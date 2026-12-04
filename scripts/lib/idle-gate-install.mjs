import {
  createIdleGate,
  gateIntervals,
  idleAfterMsFromEnv,
} from './idle-gate.mjs'

export function gateStartedIntervals(env = process.env, onChange) {
  const idleAfterMs = idleAfterMsFromEnv(env)

  if (!idleAfterMs) return undefined

  const gate = createIdleGate({ idleAfterMs })
  gateIntervals(gate, globalThis, onChange)

  return gate
}
