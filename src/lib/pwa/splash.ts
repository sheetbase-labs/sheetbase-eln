export const SPLASH_SIZES: ReadonlyArray<readonly [number, number, number]> = [
  [430, 932, 3],
  [440, 956, 3],
  [402, 874, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [414, 896, 3],
  [375, 812, 3],
  [414, 896, 2],
  [375, 667, 2],
  [1024, 1366, 2],
  [834, 1194, 2],
  [820, 1180, 2],
  [834, 1112, 2],
  [768, 1024, 2],
]

export interface SplashLink {
  rel: 'apple-touch-startup-image'
  href: string
  media: string
}

export function splashLinks(): SplashLink[] {
  return SPLASH_SIZES.map(([width, height, ratio]) => ({
    rel: 'apple-touch-startup-image' as const,
    href: `/splash/${width * ratio}x${height * ratio}.png`,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
  }))
}

export const THEME_COLOURS = { light: '#fdfdff', dark: '#111111' } as const
