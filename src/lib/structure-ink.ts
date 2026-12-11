/**
 * Colours for structure drawings that read on light and dark pages.
 *
 * OpenChemLib draws bonds and carbon labels in black and other atoms in fixed
 * colours picked for white paper (dark blue nitrogen, dark red bromine, pale
 * yellow sulfur). Black becomes the text colour, so bonds follow the theme.
 * Every other colour keeps its hue but moves into a middle lightness band that
 * stands out from both the light and the dark surface.
 *
 * Plain functions with no imports: the chemistry plugin's screens bundle this
 * same file, so the app and the plugin draw structures alike.
 */

/** The band of relative luminance an atom colour is moved into. */
export const ATOM_INK_LUMINANCE = { low: 0.16, high: 0.25 } as const

const RGB = /rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)/g

type Rgb = readonly [number, number, number]

function linear(channel: number): number {
  const c = channel / 255

  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function luminanceOf([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function mix(from: Rgb, to: number, amount: number): Rgb {
  return [
    Math.round(from[0] + (to - from[0]) * amount),
    Math.round(from[1] + (to - from[1]) * amount),
    Math.round(from[2] + (to - from[2]) * amount),
  ]
}

/** The colour moved toward white or black until it sits in the band. */
export function atomInk(rgb: Rgb): Rgb {
  const { low, high } = ATOM_INK_LUMINANCE
  const start = luminanceOf(rgb)

  if (start >= low && start <= high) return rgb
  const target = start < low ? 255 : 0
  const goal = start < low ? low + 0.01 : high - 0.01
  let lo = 0
  let hi = 1

  for (let step = 0; step < 20; step += 1) {
    const mid = (lo + hi) / 2
    const shade = luminanceOf(mix(rgb, target, mid))

    if (start < low ? shade < goal : shade > goal) lo = mid
    else hi = mid
  }

  return mix(rgb, target, hi)
}

/** A structure SVG with black as the text colour and atom colours that read on any page. */
export function readableStructureInk(svg: string): string {
  return svg.replace(RGB, (whole, r: string, g: string, b: string) => {
    const rgb: Rgb = [Number(r), Number(g), Number(b)]

    if (rgb.some((channel) => channel > 255)) return whole

    if (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0) return 'currentColor'
    const [x, y, z] = atomInk(rgb)

    return `rgb(${x},${y},${z})`
  })
}
