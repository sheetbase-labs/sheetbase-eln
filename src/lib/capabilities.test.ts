import { describe, expect, it } from 'vitest'

import {
  capabilitiesFromEnv,
  capabilityKeys,
  capabilityRoadmap,
  noCapabilities,
} from './capabilities'

describe('capabilities', () => {
  it('registers no key and gates nothing', () => {
    expect(capabilityKeys).toEqual([])
    expect(noCapabilities).toEqual({})
  })

  it('enables nothing when the allow-list is unset, empty or blank', () => {
    expect(capabilitiesFromEnv({})).toEqual({})
    expect(capabilitiesFromEnv({ SHEETBASE_CAPABILITIES: '' })).toEqual({})
    expect(capabilitiesFromEnv({ SHEETBASE_CAPABILITIES: '   ' })).toEqual({})
    expect(capabilitiesFromEnv({ SHEETBASE_CAPABILITIES: ',,' })).toEqual({})
  })

  it('ignores names that are not registered keys', () => {
    expect(
      capabilitiesFromEnv({
        SHEETBASE_CAPABILITIES:
          ' sampleMeasurements , experimentResults , notARealCapability ',
      }),
    ).toEqual({})
  })

  it('tracks every registered key in the roadmap map', () => {
    const ordered = (keys: string[]) =>
      keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

    expect(ordered(Object.keys(capabilityRoadmap))).toEqual(
      ordered([...capabilityKeys]),
    )

    for (const key of capabilityKeys) {
      expect(capabilityRoadmap[key]).toMatch(/^RM-\d+$/)
    }
  })
})
