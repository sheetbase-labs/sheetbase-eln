import { acceptsEncoding } from './accept-encoding.mjs'

const COMPRESSIBLE =
  /^(text\/(html|plain|css|csv|javascript)|application\/(json|javascript|xml|openapi\+json|problem\+json|vnd\.pgrst\.[a-z.+-]*json)|image\/svg\+xml)\b/i

const MIN_BYTES = 1024

export function dynamicEncoding({
  contentType,
  contentEncoding,
  contentLength,
  acceptEncoding,
}) {
  if (contentEncoding) return null

  if (!contentType || !COMPRESSIBLE.test(contentType)) return null

  if (contentLength != null && Number(contentLength) < MIN_BYTES) return null

  if (acceptsEncoding(acceptEncoding, 'br')) return 'br'

  if (acceptsEncoding(acceptEncoding, 'gzip')) return 'gzip'

  return null
}
