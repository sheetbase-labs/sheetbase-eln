import { loadJsqrCodeDecoder } from './jsqr-code-decoder'

export const SCAN_FORMATS = ['qr_code', 'data_matrix', 'code_128'] as const

export interface CodeDecoder {
  readonly name: string

  readonly formats?: readonly string[]

  detect: (video: HTMLVideoElement) => Promise<string[]>
}

interface DetectedCode {
  rawValue: string
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => {
  detect: (source: HTMLVideoElement) => Promise<DetectedCode[]>
}

export interface DetectorHost {
  BarcodeDetector?: BarcodeDetectorCtor
}

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorCtor
  }
}

export type FallbackDecoderLoader = () => Promise<CodeDecoder | null>

export const defaultFallbackDecoderLoader: FallbackDecoderLoader =
  loadJsqrCodeDecoder

let fallbackDecoderLoader: FallbackDecoderLoader | null = null

export function setFallbackDecoderLoader(
  loader: FallbackDecoderLoader | null,
): void {
  fallbackDecoderLoader = loader
}

export function nativeCodeDecoder(
  host: DetectorHost | undefined = typeof window === 'undefined'
    ? undefined
    : window,
  formats: readonly string[] = SCAN_FORMATS,
): CodeDecoder | null {
  const Ctor = host?.BarcodeDetector

  if (!Ctor) return null
  const detector = new Ctor({ formats: [...formats] })

  return {
    name: 'BarcodeDetector',
    formats: [...formats],
    async detect(video) {
      const codes = await detector.detect(video)

      return codes.map((code) => code.rawValue)
    },
  }
}

export async function loadCodeDecoder(
  host: DetectorHost | undefined = typeof window === 'undefined'
    ? undefined
    : window,
  formats: readonly string[] = SCAN_FORMATS,
): Promise<CodeDecoder | null> {
  const native = nativeCodeDecoder(host, formats)

  if (native) return native

  try {
    return await (fallbackDecoderLoader ?? defaultFallbackDecoderLoader)()
  } catch {
    return null
  }
}
