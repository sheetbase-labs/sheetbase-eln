export function createIdleGate({ idleAfterMs, now = Date.now }) {
  let lastActivity = now()
  let open = 0

  return {
    touch() {
      lastActivity = now()
    },

    hold() {
      open += 1
      lastActivity = now()
      let released = false

      return () => {
        if (released) return
        released = true
        open -= 1
        lastActivity = now()
      }
    },
    isIdle() {
      return open === 0 && now() - lastActivity >= idleAfterMs
    },
  }
}

export function idleAfterMsFromEnv(env = process.env) {
  const value = Number(env.SHEETBASE_IDLE_AFTER_MS)

  return Number.isFinite(value) && value > 0 ? value : null
}

export function gateIntervals(gate, target = globalThis, onChange) {
  const original = target.setInterval
  let wasIdle = false

  target.setInterval = function gatedSetInterval(callback, delay, ...args) {
    return original.call(
      target,
      (...tickArgs) => {
        const idle = gate.isIdle()

        if (idle !== wasIdle) {
          wasIdle = idle
          onChange?.(idle)
        }

        if (idle) return

        return callback(...tickArgs)
      },
      delay,
      ...args,
    )
  }

  return () => {
    target.setInterval = original
  }
}
