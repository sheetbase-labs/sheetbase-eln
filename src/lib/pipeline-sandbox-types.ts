import { types } from 'pg'
import type { ClientConfig } from 'pg'

function readWhole(text: string): number | string {
  const value = Number(text)

  return Number.isSafeInteger(value) ? value : text
}

function readDecimal(text: string): number | string {
  const value = Number(text)

  return Number.isFinite(value) ? value : text
}

function readMoment(text: string): string {
  const moment = new Date(text)

  return Number.isNaN(moment.getTime()) ? text : moment.toISOString()
}

/**
 * How the sandbox reads values: as JSON can hold them, since a step's rows go
 * on to the next step, the run's manifest and the output. The driver's own
 * defaults hand whole and decimal numbers back as text, and dates as Date
 * objects at midnight in the server's time zone, which is the day before
 * anywhere east of UTC.
 */
export const SANDBOX_TYPES: ClientConfig['types'] = {
  getTypeParser: (oid, format) => {
    switch (oid) {
      case types.builtins.INT8:
        return readWhole
      case types.builtins.NUMERIC:
        return readDecimal
      case types.builtins.DATE:
        return (text: string) => text
      case types.builtins.TIMESTAMPTZ:
        return readMoment
      case types.builtins.TIMESTAMP:
        return (text: string) => readMoment(`${text}Z`)
      case types.builtins.INTERVAL:
        return (text: string) =>
          types
            .getTypeParser(types.builtins.INTERVAL)(text)
            .toISO()
            .replace('P0Y0M', 'P')
      default:
        return types.getTypeParser(oid, format)
    }
  },
}
