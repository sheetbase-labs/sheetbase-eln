import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { contrastRatio, oklchToSrgb } from './contrast'
import { atomInk, readableStructureInk } from './structure-ink'

const styles = readFileSync('src/styles.css', 'utf8')

// The light theme sets each surface first, the dark theme second.
function surfaces(theme: 0 | 1): Array<[string, [number, number, number]]> {
  return ['background', 'card', 'muted'].map((name) => {
    const match = [
      ...styles.matchAll(
        new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`, 'g'),
      ),
    ].at(theme)

    if (!match) throw new Error(`--${name} is not an oklch colour`)

    return [
      `${theme ? 'dark' : 'light'} --${name}`,
      oklchToSrgb({
        L: Number(match[1]),
        C: Number(match[2]),
        h: Number(match[3]),
      }),
    ]
  })
}

const LIGHT = surfaces(0)
const DARK = surfaces(1)

// The colours OpenChemLib 9 gives atom labels: N, O, F, Cl, Br, I, S, P, Si,
// B and the grey used for query features.
const OCL_ATOM_COLOURS: Array<[number, number, number]> = [
  [48, 80, 248],
  [255, 13, 13],
  [144, 224, 80],
  [31, 240, 31],
  [166, 41, 41],
  [148, 0, 148],
  [255, 255, 48],
  [255, 128, 0],
  [240, 200, 160],
  [255, 181, 181],
  [128, 128, 128],
]

describe('structure ink', () => {
  it('draws bonds and carbon in the text colour', () => {
    expect(
      readableStructureInk(
        '<line stroke="rgb(0,0,0)"/><text fill="rgb(0, 0, 0)">C</text>',
      ),
    ).toBe('<line stroke="currentColor"/><text fill="currentColor">C</text>')
  })

  it.each(OCL_ATOM_COLOURS)(
    'keeps atom colour rgb(%i,%i,%i) readable on every light and dark surface',
    (r, g, b) => {
      const [x, y, z] = atomInk([r, g, b])
      const ink: [number, number, number] = [x / 255, y / 255, z / 255]

      for (const [name, surface] of [...LIGHT, ...DARK]) {
        expect(
          contrastRatio(ink, surface),
          `rgb(${r},${g},${b}) on ${name}`,
        ).toBeGreaterThanOrEqual(3)
      }
    },
  )

  it('keeps the hue of an atom colour', () => {
    const [r, g, b] = atomInk([48, 80, 248])

    expect(b).toBeGreaterThan(r)
    expect(b).toBeGreaterThan(g)
  })

  it('rewrites every colour in a drawing and leaves the rest alone', () => {
    const svg =
      '<svg><text fill="rgb(48,80,248)">N</text><line stroke="rgb(0,0,0)" stroke-width="1.1"/></svg>'

    const out = readableStructureInk(svg)

    expect(out).not.toContain('rgb(48,80,248)')
    expect(out).toContain('stroke="currentColor" stroke-width="1.1"')
  })
})
