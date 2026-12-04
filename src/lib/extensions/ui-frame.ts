import { PLUGIN_UI_SDK_NAME } from './package'

export const PLUGIN_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  'worker-src blob:',
  'connect-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  'sandbox allow-scripts',
].join('; ')

export const PLUGIN_FRAME_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': PLUGIN_FRAME_CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
} satisfies Record<string, string>

function resolveRelative(base: string, href: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null
  const parts = base.split('/').slice(0, -1)

  for (const part of href.split(/[?#]/)[0].split('/')) {
    if (part === '' || part === '.') continue

    if (part === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else parts.push(part)
  }

  return parts.join('/')
}

const scriptSafe = (source: string) => source.replace(/<\/(script)/gi, '<\\/$1')
const styleSafe = (source: string) => source.replace(/<\/(style)/gi, '<\\/$1')

const MIME = new Map([['svg', 'image/svg+xml']])

export function buildPluginFrame(
  files: Readonly<Partial<Record<string, string>>>,
  entry: string,
  sdkSource: string,
): string | null {
  const html = files[entry]

  if (html === undefined) return null
  let sdkReferences = 0

  const inlined: string[] = []
  const stash = (block: string) => `\uE000${inlined.push(block) - 1}\uE001`

  let out = html.replace(
    /<script\b([^>]*?)\bsrc\s*=\s*(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi,
    (_whole, before: string, _q: string, src: string, after: string) => {
      if (src.split('/').pop() === PLUGIN_UI_SDK_NAME) {
        sdkReferences += 1

        return stash(`<script>${scriptSafe(sdkSource)}</script>`)
      }

      const path = resolveRelative(entry, src)
      const code = path ? files[path] : undefined

      if (code === undefined) return ''

      const module = /\btype\s*=\s*["']?module["']?/i.test(`${before} ${after}`)

      return stash(
        `<script${module ? ' type="module"' : ''}>${scriptSafe(code)}</script>`,
      )
    },
  )

  out = out.replace(
    /<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi,
    (tag) => {
      const href = /\bhref\s*=\s*(["'])([^"']+)\1/i.exec(tag)?.[2]
      const path = href ? resolveRelative(entry, href) : null
      const css = path ? files[path] : undefined

      return css === undefined ? '' : stash(`<style>${styleSafe(css)}</style>`)
    },
  )
  out = out.replace(
    /(\b(?:src|href)\s*=\s*)(["'])([^"']+)\2/gi,
    (whole, lead: string, quote: string, ref: string) => {
      if (ref.startsWith('#') || ref.startsWith('data:')) return whole
      const path = resolveRelative(entry, ref)
      const ext = path?.split('.').pop()?.toLowerCase() ?? ''
      const body = path ? files[path] : undefined
      const mime = MIME.get(ext)

      if (body === undefined || !mime) return `${lead}${quote}${quote}`

      return `${lead}${quote}data:${mime};base64,${btoa(unescape(encodeURIComponent(body)))}${quote}`
    },
  )
  out = out.replace(
    /\uE000(\d+)\uE001/g,
    (_whole, index: string) => inlined[Number(index)] ?? '',
  )

  if (sdkReferences === 0) {
    const tag = `<script>${scriptSafe(sdkSource)}</script>`
    out = /<head[^>]*>/i.test(out)
      ? out.replace(/<head[^>]*>/i, (head) => `${head}${tag}`)
      : `${tag}${out}`
  }

  return out
}
