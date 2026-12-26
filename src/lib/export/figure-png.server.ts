import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas'

import interFont from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline'

import type { PdfFigure } from './chart-figure'
import { FIGURE_WIDTH, figureSvg } from './figure-svg'
import { figureHeight } from './figure-draw'

const SCALE = 3

let fontReady = false

/** The server has no fonts of its own, so the app's font goes with the code. */
export function registerFont(): void {
  if (fontReady) return

  GlobalFonts.register(
    Buffer.from(interFont.slice(interFont.indexOf(',') + 1), 'base64'),
    'Inter',
  )
  fontReady = true
}

export interface FigurePicture {
  png: Uint8Array
  width: number
  height: number
}

/** The figure as a picture, for files that can't hold a drawing. */
export async function figurePng(figure: PdfFigure): Promise<FigurePicture> {
  registerFont()

  const width = FIGURE_WIDTH
  const height = figureHeight(figure)

  const svg = (await figureSvg(figure)).replace(
    `width="${width}" height="${height}"`,
    `width="${width * SCALE}" height="${height * SCALE}"`,
  )

  const canvas = createCanvas(width * SCALE, height * SCALE)
  const context = canvas.getContext('2d')

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(await loadImage(Buffer.from(svg)), 0, 0)

  return { png: new Uint8Array(await canvas.encode('png')), width, height }
}
