import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import { cn } from '#/lib/utils'

type FileTypeCategory =
  | 'archive'
  | 'audio'
  | 'code'
  | 'design'
  | 'document'
  | 'empty'
  | 'executable'
  | 'file'
  | 'folder'
  | 'font'
  | 'image'
  | 'presentation'
  | 'spreadsheet'
  | 'video'

type FileTypeExtension = {
  category: FileTypeCategory

  color: string

  label?: string
}

const NEUTRAL =
  'text-fg-muted [--file-type-fill:color-mix(in_oklab,currentColor_45%,white)] [--file-type-glyph:color-mix(in_oklab,currentColor_80%,black)]'

const AMBER = 'text-warning-text'

const CATEGORY_COLORS: Record<FileTypeCategory, string> = {
  archive: NEUTRAL,
  audio: 'text-primary-text',
  code: 'text-link',
  design: 'text-primary-text',
  document: 'text-link',
  empty: NEUTRAL,
  executable: NEUTRAL,
  file: NEUTRAL,
  folder: 'text-primary-text',
  font: NEUTRAL,
  image: 'text-primary-text',
  presentation: 'text-danger-text',
  spreadsheet: 'text-success-text',
  video: 'text-link',
}

const CATEGORY_NAMES: Record<FileTypeCategory, string> = {
  archive: 'Archive',
  audio: 'Audio file',
  code: 'Code file',
  design: 'Design file',
  document: 'Document',
  empty: 'File',
  executable: 'Application',
  file: 'File',
  folder: 'Folder',
  font: 'Font file',
  image: 'Image',
  presentation: 'Presentation',
  spreadsheet: 'Spreadsheet',
  video: 'Video',
}

const FILE_TYPE_EXTENSIONS = {
  pdf: { category: 'document', color: 'text-warning-text' },
  doc: { category: 'document', color: 'text-link' },
  docx: { category: 'document', color: 'text-link' },
  odt: { category: 'document', color: 'text-link' },
  rtf: { category: 'document', color: 'text-link' },
  pages: { category: 'document', color: 'text-warning-text' },
  txt: { category: 'document', color: NEUTRAL },
  md: { category: 'document', color: NEUTRAL },
  log: { category: 'document', color: NEUTRAL },
  mdx: { category: 'document', color: AMBER },
  mdc: { category: 'document', color: NEUTRAL },
  eml: { category: 'document', color: NEUTRAL },
  srt: { category: 'document', color: NEUTRAL },
  vtt: { category: 'document', color: NEUTRAL },

  xls: { category: 'spreadsheet', color: 'text-success-text' },
  xlsx: { category: 'spreadsheet', color: 'text-success-text' },
  xlsm: { category: 'spreadsheet', color: 'text-success-text' },
  ods: { category: 'spreadsheet', color: 'text-success-text' },
  csv: { category: 'spreadsheet', color: 'text-success-text' },
  tsv: { category: 'spreadsheet', color: 'text-success-text' },
  numbers: {
    category: 'spreadsheet',
    color: 'text-success-text',
    label: 'NUM',
  },
  parquet: { category: 'spreadsheet', color: NEUTRAL, label: 'PARQ' },
  sqlite: { category: 'spreadsheet', color: 'text-link' },
  db: { category: 'spreadsheet', color: NEUTRAL },

  ppt: { category: 'presentation', color: 'text-danger-text' },
  pptx: { category: 'presentation', color: 'text-danger-text' },
  odp: { category: 'presentation', color: 'text-danger-text' },
  key: { category: 'presentation', color: 'text-link' },

  png: { category: 'image', color: AMBER },
  jpg: { category: 'image', color: 'text-primary-text' },
  jpeg: { category: 'image', color: 'text-primary-text' },
  gif: { category: 'image', color: 'text-primary-text' },
  webp: { category: 'image', color: 'text-primary-text' },
  avif: { category: 'image', color: 'text-primary-text' },
  heic: { category: 'image', color: 'text-primary-text' },
  bmp: { category: 'image', color: 'text-primary-text' },
  tif: { category: 'image', color: 'text-primary-text' },
  tiff: { category: 'image', color: 'text-primary-text' },
  ico: { category: 'image', color: 'text-primary-text' },
  raw: { category: 'image', color: NEUTRAL },
  svg: { category: 'image', color: AMBER },
  jxl: { category: 'image', color: 'text-primary-text' },

  mp4: { category: 'video', color: 'text-link' },
  mov: { category: 'video', color: 'text-link' },
  avi: { category: 'video', color: 'text-link' },
  mkv: { category: 'video', color: 'text-link' },
  webm: { category: 'video', color: 'text-link' },
  mpeg: { category: 'video', color: 'text-link' },
  mpg: { category: 'video', color: 'text-link' },
  wmv: { category: 'video', color: 'text-link' },
  m3u8: { category: 'video', color: 'text-link' },

  mp3: { category: 'audio', color: 'text-primary-text' },
  wav: { category: 'audio', color: 'text-primary-text' },
  aac: { category: 'audio', color: 'text-primary-text' },
  flac: { category: 'audio', color: 'text-primary-text' },
  ogg: { category: 'audio', color: 'text-primary-text' },
  m4a: { category: 'audio', color: 'text-primary-text' },
  aiff: { category: 'audio', color: 'text-primary-text' },
  opus: { category: 'audio', color: 'text-primary-text' },

  js: { category: 'code', color: AMBER },
  jsx: { category: 'code', color: AMBER },
  mjs: { category: 'code', color: AMBER },
  ts: { category: 'code', color: 'text-link' },
  tsx: { category: 'code', color: 'text-link' },
  html: { category: 'code', color: 'text-warning-text' },
  htm: { category: 'code', color: 'text-warning-text' },
  css: { category: 'code', color: 'text-primary-text' },
  scss: { category: 'code', color: 'text-primary-text' },
  json: { category: 'code', color: NEUTRAL },
  xml: { category: 'code', color: NEUTRAL },
  yaml: { category: 'code', color: NEUTRAL },
  yml: { category: 'code', color: NEUTRAL },
  sql: { category: 'code', color: NEUTRAL },
  py: { category: 'code', color: 'text-link' },
  java: { category: 'code', color: 'text-warning-text' },
  php: { category: 'code', color: 'text-link' },
  rb: { category: 'code', color: 'text-danger-text' },
  go: { category: 'code', color: 'text-link' },
  rs: { category: 'code', color: 'text-warning-text' },
  c: { category: 'code', color: NEUTRAL },
  cpp: { category: 'code', color: 'text-link' },
  h: { category: 'code', color: NEUTRAL },
  cs: { category: 'code', color: 'text-primary-text' },
  sh: { category: 'code', color: 'text-success-text' },
  rss: { category: 'code', color: 'text-warning-text' },
  cjs: { category: 'code', color: AMBER },
  mts: { category: 'code', color: 'text-link' },
  vue: { category: 'code', color: 'text-success-text' },
  svelte: { category: 'code', color: 'text-warning-text' },
  astro: { category: 'code', color: 'text-warning-text' },
  graphql: { category: 'code', color: 'text-primary-text', label: 'GQL' },
  gql: { category: 'code', color: 'text-primary-text' },
  prisma: { category: 'code', color: 'text-link' },
  wasm: { category: 'code', color: 'text-link' },
  map: { category: 'code', color: NEUTRAL },
  kt: { category: 'code', color: 'text-primary-text' },
  kts: { category: 'code', color: 'text-primary-text' },
  swift: { category: 'code', color: 'text-danger-text' },
  dart: { category: 'code', color: 'text-link' },
  lua: { category: 'code', color: 'text-link' },
  r: { category: 'code', color: 'text-link' },
  scala: { category: 'code', color: 'text-danger-text' },
  ex: { category: 'code', color: 'text-primary-text' },
  exs: { category: 'code', color: 'text-primary-text' },
  hpp: { category: 'code', color: 'text-link' },
  cc: { category: 'code', color: 'text-link' },
  cu: { category: 'code', color: 'text-success-text' },
  ps1: { category: 'code', color: 'text-link' },
  bat: { category: 'code', color: 'text-success-text' },
  bash: { category: 'code', color: 'text-success-text' },
  zsh: { category: 'code', color: 'text-success-text' },
  gradle: { category: 'code', color: 'text-link' },
  ipynb: { category: 'code', color: 'text-warning-text' },

  env: { category: 'code', color: NEUTRAL },
  toml: { category: 'code', color: NEUTRAL },
  ini: { category: 'code', color: NEUTRAL },
  conf: { category: 'code', color: NEUTRAL },
  jsonc: { category: 'code', color: NEUTRAL },
  lock: { category: 'code', color: NEUTRAL },
  git: { category: 'code', color: 'text-danger-text' },
  ignore: { category: 'code', color: NEUTRAL },
  dockerfile: { category: 'code', color: 'text-link', label: 'DOCK' },
  makefile: { category: 'code', color: 'text-success-text', label: 'MAKE' },
  tf: { category: 'code', color: 'text-primary-text' },
  tfvars: { category: 'code', color: 'text-primary-text' },
  hcl: { category: 'code', color: 'text-primary-text' },
  proto: { category: 'code', color: 'text-link' },
  jsonl: { category: 'code', color: NEUTRAL },
  ndjson: { category: 'code', color: NEUTRAL },
  diff: { category: 'code', color: NEUTRAL },
  patch: { category: 'code', color: NEUTRAL },
  pem: { category: 'code', color: NEUTRAL },
  crt: { category: 'code', color: NEUTRAL },

  zip: { category: 'archive', color: NEUTRAL },
  rar: { category: 'archive', color: NEUTRAL },
  '7z': { category: 'archive', color: NEUTRAL },
  tar: { category: 'archive', color: NEUTRAL },
  gz: { category: 'archive', color: NEUTRAL },
  tgz: { category: 'archive', color: NEUTRAL },
  bz2: { category: 'archive', color: NEUTRAL },
  xz: { category: 'archive', color: NEUTRAL },
  zst: { category: 'archive', color: NEUTRAL },
  jar: { category: 'archive', color: 'text-warning-text' },
  whl: { category: 'archive', color: 'text-link' },

  safetensors: { category: 'archive', color: NEUTRAL, label: 'SAFE' },
  gguf: { category: 'archive', color: NEUTRAL },
  onnx: { category: 'archive', color: NEUTRAL },
  pt: { category: 'archive', color: 'text-danger-text' },

  fig: { category: 'design', color: 'text-primary-text' },
  sketch: { category: 'design', color: 'text-warning-text' },
  psd: { category: 'design', color: 'text-link' },
  ai: { category: 'design', color: 'text-warning-text' },
  eps: { category: 'design', color: 'text-primary-text' },
  indd: { category: 'design', color: 'text-primary-text' },
  aep: { category: 'design', color: 'text-primary-text' },
  xd: { category: 'design', color: 'text-primary-text' },

  exe: { category: 'executable', color: NEUTRAL },
  msi: { category: 'executable', color: NEUTRAL },
  dmg: { category: 'executable', color: NEUTRAL },
  apk: { category: 'executable', color: 'text-success-text' },
  deb: { category: 'executable', color: 'text-danger-text' },
  iso: { category: 'executable', color: NEUTRAL },
  app: { category: 'executable', color: NEUTRAL },
  pkg: { category: 'executable', color: NEUTRAL },
  ipa: { category: 'executable', color: NEUTRAL },
  aab: { category: 'executable', color: 'text-success-text' },
  rpm: { category: 'executable', color: 'text-danger-text' },

  ttf: { category: 'font', color: NEUTRAL },
  otf: { category: 'font', color: NEUTRAL },
  woff: { category: 'font', color: NEUTRAL },
  woff2: { category: 'font', color: NEUTRAL },
} satisfies Record<string, FileTypeExtension>

const FILE_TYPE_CATEGORIES = [
  'archive',
  'audio',
  'code',
  'design',
  'document',
  'empty',
  'executable',
  'folder',
  'font',
  'image',
  'presentation',
  'spreadsheet',
  'video',
] as const satisfies readonly FileTypeCategory[]

type FileTypeExtensionName = keyof typeof FILE_TYPE_EXTENSIONS

type FileTypeName =
  FileTypeExtensionName | (typeof FILE_TYPE_CATEGORIES)[number]

// SAFETY: `Object.keys` types its result as `string[]`, but it reads the keys

const FILE_TYPE_EXTENSION_NAMES = Object.keys(
  FILE_TYPE_EXTENSIONS,
) as FileTypeExtensionName[]

type ResolvedFileType = {
  type: string
  category: FileTypeCategory

  label?: string
  color: string
}

function lookup<T>(
  table: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : undefined
}

function isCategory(value: string): value is FileTypeCategory {
  return FILE_TYPE_CATEGORIES.some((category) => category === value)
}

function labelText(label: ReactNode): string | null {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- `label` is a public ReactNode prop: text and a rendered node are distinguishable only by the runtime representation, and this is the boundary where that is decided.
  return typeof label === 'string' ? label : null
}

function resolveFileType(type?: string): ResolvedFileType {
  const key = (type ?? '').trim().toLowerCase().replace(/^\.+/, '')

  if (!key || key === 'empty') {
    return { type: 'empty', category: 'empty', color: CATEGORY_COLORS.empty }
  }

  const extension = lookup<FileTypeExtension>(FILE_TYPE_EXTENSIONS, key)

  if (extension) {
    return {
      type: key,
      category: extension.category,
      label: extension.label ?? key.toUpperCase(),
      color: extension.color,
    }
  }

  if (isCategory(key)) {
    return { type: key, category: key, color: CATEGORY_COLORS[key] }
  }

  return {
    type: key,
    category: 'file',
    label: key.toUpperCase(),
    color: CATEGORY_COLORS.file,
  }
}

const MIME_TYPES = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/rtf': 'rtf',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.ms-excel.sheet.macroenabled.12': 'xlsm',
  'application/vnd.apple.keynote': 'key',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/vnd.rar': 'rar',
  'application/x-rar-compressed': 'rar',
  'application/x-7z-compressed': '7z',
  'application/x-tar': 'tar',
  'application/gzip': 'gz',
  'application/x-gzip': 'gz',
  'application/x-bzip2': 'bz2',
  'application/json': 'json',
  'application/xml': 'xml',
  'application/yaml': 'yaml',
  'application/x-yaml': 'yaml',
  'application/rss+xml': 'rss',
  'application/javascript': 'js',
  'application/x-httpd-php': 'php',
  'application/x-sh': 'sh',
  'application/x-msdownload': 'exe',
  'application/x-msi': 'msi',
  'application/vnd.android.package-archive': 'apk',
  'application/vnd.debian.binary-package': 'deb',
  'application/x-apple-diskimage': 'dmg',
  'application/x-iso9660-image': 'iso',
  'application/x-font-ttf': 'ttf',
  'application/font-woff': 'woff',
  'application/postscript': 'eps',
  'application/vnd.adobe.photoshop': 'psd',
  'image/vnd.adobe.photoshop': 'psd',
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'video/quicktime': 'mov',
  'video/x-msvideo': 'avi',
  'video/x-matroska': 'mkv',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/x-flac': 'flac',
  'audio/x-aiff': 'aiff',
  'video/x-ms-wmv': 'wmv',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/x-markdown': 'md',
  'text/x-python': 'py',
  'text/x-c': 'c',
  'text/yaml': 'yaml',
  'text/csv': 'csv',
  'text/tab-separated-values': 'tsv',
  'text/html': 'html',
  'text/css': 'css',
  'text/javascript': 'js',
  'text/xml': 'xml',
  'application/node': 'cjs',
  'application/java-archive': 'jar',
  'application/x-ipynb+json': 'ipynb',
  'application/x-ndjson': 'ndjson',
  'application/vnd.sqlite3': 'sqlite',
  'application/x-sqlite3': 'sqlite',
  'application/vnd.apple.mpegurl': 'm3u8',
  'application/x-mpegurl': 'm3u8',
  'application/x-subrip': 'srt',
  'message/rfc822': 'eml',
  'application/x-rpm': 'rpm',
  'application/x-pem-file': 'pem',
  'application/x-x509-ca-cert': 'crt',
  'application/pkix-cert': 'crt',
  'application/zstd': 'zst',
  'application/x-xz': 'xz',
  'text/x-c++src': 'cpp',
  'text/x-c++hdr': 'hpp',
  'text/x-kotlin': 'kt',
  'text/x-swift': 'swift',
  'text/x-rsrc': 'r',
  'text/x-lua': 'lua',
  'text/x-scala': 'scala',
  'text/x-diff': 'diff',
  'text/x-patch': 'patch',
  'text/x-makefile': 'makefile',
} satisfies Record<string, FileTypeName>

const FILE_NAMES = {
  containerfile: 'dockerfile',
  gnumakefile: 'makefile',
  '.dev.vars': 'env',
  '.gitignore': 'git',
  '.gitattributes': 'git',
  '.gitmodules': 'git',
  '.gitkeep': 'git',
  '.gitconfig': 'git',
  '.git-blame-ignore-revs': 'git',
  '.mailmap': 'git',
  'bun.lockb': 'lock',
  'go.sum': 'lock',
  'go.mod': 'go',
  'go.work': 'go',
  gemfile: 'rb',
  rakefile: 'rb',
  brewfile: 'rb',
  podfile: 'rb',
  vagrantfile: 'rb',
  fastfile: 'rb',
  '.bashrc': 'bash',
  '.bash_profile': 'bash',
  '.bash_aliases': 'bash',
  '.bash_logout': 'bash',
  '.zshrc': 'zsh',
  '.zprofile': 'zsh',
  '.zshenv': 'zsh',
  '.zlogin': 'zsh',
  '.envrc': 'sh',
  '.profile': 'sh',
  '.editorconfig': 'ini',
  '.npmrc': 'ini',
  '.pypirc': 'ini',
  '.flake8': 'ini',
  '.pylintrc': 'ini',
  '.coveragerc': 'ini',
  caddyfile: 'conf',
  '.htaccess': 'conf',
  '.babelrc': 'json',
  '.swcrc': 'json',
  '.cursorrules': 'md',
  readme: 'txt',
  license: 'txt',
  licence: 'txt',
  changelog: 'txt',
  codeowners: 'txt',
  '.nvmrc': 'txt',
  '.node-version': 'txt',
  '.python-version': 'txt',
  '.ruby-version': 'txt',
  '.tool-versions': 'txt',
  '.terraform-version': 'txt',
} satisfies Record<string, FileTypeName>

const EXTENSION_ALIASES = {
  cer: 'crt',
  mak: 'makefile',
  mk: 'makefile',
  sqlite3: 'sqlite',
} satisfies Record<string, FileTypeName>

const NAME_PATTERNS: [RegExp, FileTypeName][] = [
  [/^\.env\./, 'env'],
  [/^(docker|container)file\./, 'dockerfile'],
  [/^\.[\w-]+ignore$/, 'ignore'],
]

const MIME_FAMILIES = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  font: 'font',
  text: 'txt',
} satisfies Record<string, FileTypeName>

const MIME_PATTERN =
  /^(application|audio|font|image|message|model|multipart|text|video)\/[\w.+-]+$/

const URL_ORIGIN = /^[a-z][\w+.-]*:\/\/[^/]*/

const NAME_END = /(\.\d*[a-z][a-z\d]*|[\\/])$/

function getFileType(value: string): FileTypeName | (string & {}) {
  let input = value.trim().toLowerCase()

  if (URL_ORIGIN.test(input)) {
    input = input.split(/[?#]/)[0].replace(URL_ORIGIN, '')

    if (input === '/') return 'empty'
  } else if (!NAME_END.test(input)) {
    input = input.split(/[?#]/)[0]
  }

  if (!input) return 'empty'

  if (input.endsWith('/') || input.endsWith('\\')) return 'folder'

  const mime = input.split(';')[0].trim()

  if (MIME_PATTERN.test(mime)) {
    const mimeType = lookup(MIME_TYPES, mime)

    if (mimeType) return mimeType

    const [family, subtype] = mime.split('/')

    const tail = subtype.slice(subtype.lastIndexOf('.') + 1)
    const tailExtension = lookup<FileTypeExtension>(FILE_TYPE_EXTENSIONS, tail)

    if (subtype.includes('.') && tailExtension) return tail

    const subtypeExtension = lookup<FileTypeExtension>(
      FILE_TYPE_EXTENSIONS,
      subtype,
    )

    if (
      subtypeExtension &&
      (family === 'application' ||
        family === 'text' ||
        subtypeExtension.category === family)
    ) {
      return subtype
    }

    return lookup(MIME_FAMILIES, family) ?? 'empty'
  }

  const name = input.split(/[\\/]/).pop() ?? ''

  const knownName = lookup(FILE_NAMES, name)

  if (knownName) return knownName

  const dot = name.lastIndexOf('.')
  const extension = name.slice(dot + 1)
  const alias = lookup(EXTENSION_ALIASES, extension)

  if (alias) return alias

  if (!lookup(FILE_TYPE_EXTENSIONS, extension)) {
    const match = NAME_PATTERNS.find(([pattern]) => pattern.test(name))

    if (match) return match[1]
  }

  if (dot <= 0) {
    return resolveFileType(extension).category === 'file' ? 'empty' : extension
  }

  return extension || 'empty'
}

function getFileTypeCategory(type?: string): FileTypeCategory {
  return resolveFileType(type).category
}

const STROKE = { vectorEffect: 'non-scaling-stroke' } as const

const GLYPHS: Partial<Record<FileTypeCategory, ReactNode>> = {
  document: <path {...STROKE} d="M8 12h8M8 15h5.5M8 18h7" />,
  spreadsheet: (
    <>
      <rect {...STROKE} x="7.5" y="11" width="9" height="8" rx="1" />
      <path {...STROKE} d="M7.5 14.5h9M11 11v8" />
    </>
  ),
  presentation: (
    <>
      <rect {...STROKE} x="7" y="11" width="10" height="5.5" rx="1" />
      <path {...STROKE} d="m9.5 19.5 2.5-3 2.5 3" />
    </>
  ),
  image: (
    <>
      <path {...STROKE} d="m7 19.5 3.5-5.5 2.75 3.75 1.25-1.75 2.5 3.5Z" />
      <circle {...STROKE} cx="14.25" cy="12" r="1.25" />
    </>
  ),
  video: <path {...STROKE} d="M9.5 11v8l7-4Z" />,
  audio: (
    <>
      <path {...STROKE} d="M12.5 18v-7l3 1.5" />
      <circle {...STROKE} cx="10.75" cy="18" r="1.75" />
    </>
  ),
  code: <path {...STROKE} d="m10 12-3 3 3 3m4-6 3 3-3 3" />,
  archive: (
    <>
      <rect {...STROKE} x="7" y="11" width="10" height="3" rx="0.75" />
      <path
        {...STROKE}
        d="M8 14v4.5a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V14M11 16.5h2"
      />
    </>
  ),
  design: (
    <>
      <circle {...STROKE} cx="10.5" cy="13" r="2.5" />
      <rect {...STROKE} x="12" y="14.5" width="5" height="5" rx="1" />
    </>
  ),
  executable: (
    <>
      <rect {...STROKE} x="7.5" y="10.75" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="13" y="10.75" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="7.5" y="16.25" width="3.5" height="3.5" rx="0.75" />
      <rect {...STROKE} x="13" y="16.25" width="3.5" height="3.5" rx="0.75" />
    </>
  ),
  font: <path {...STROKE} d="M8.5 12.5V11h7v1.5M12 11v8m-1.5 0h3" />,
  folder: (
    <path
      {...STROKE}
      d="M7 12a1 1 0 0 1 1-1h2.25a1 1 0 0 1 .8.4l.9 1.1H16a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1Z"
    />
  ),
}

const PAGE_PATH =
  'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7.586a2 2 0 0 1 1.414.586l4.414 4.414A2 2 0 0 1 20 8.414V20a2 2 0 0 1-2 2Z'

const FOLD_PATH = 'M14 2v5a1 1 0 0 0 1 1h5'

const FLAP_PATH =
  'M13.586 2a2 2 0 0 1 1.414.586l4.414 4.414A2 2 0 0 1 20 8.414V8h-5a1 1 0 0 1-1-1V2Z'

const PAGE_PATH_SQUARE = 'M4 22V2h10l6 6v14Z'
const FOLD_PATH_SQUARE = 'M14 2v6h6'
const FLAP_PATH_SQUARE = 'M14 2l6 6h-6Z'
const ROUND = '[display:var(--file-type-round,inline)]'
const SQUARE = '[display:var(--file-type-square,none)]'

const fileTypeVariants = cva(
  [
    '@container relative inline-block shrink-0 align-middle leading-none select-none',
    'size-(--file-type-size)',
    '[--file-type-foreground:var(--inverse-text)]',
  ],
  {
    variants: {
      size: {
        mini: '[--file-type-size:--spacing(4.5)]',
        xs: '[--file-type-size:--spacing(6)]',
        sm: '[--file-type-size:--spacing(8)]',
        default: '[--file-type-size:--spacing(10)]',
        lg: '[--file-type-size:--spacing(12)]',
        xl: '[--file-type-size:--spacing(14)]',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
)

type FileTypeVariant = 'outline' | 'solid' | 'light' | 'mono'

const MONO = 'text-muted-foreground [--file-type-foreground:var(--background)]'

const PAGE_CLASS: Record<FileTypeVariant, string> = {
  outline: 'fill-transparent stroke-(color:--file-type-outline)',
  light: 'fill-muted stroke-(color:--file-type-outline)',
  solid:
    'fill-[var(--file-type-fill,currentColor)] stroke-[var(--file-type-fill,currentColor)]',
  mono: 'fill-transparent stroke-(color:--file-type-outline)',
}

const FOLD_CLASS: Record<FileTypeVariant, string> = {
  outline: 'stroke-(color:--file-type-outline)',
  light: 'stroke-(color:--file-type-outline)',
  solid: 'stroke-white/45',
  mono: 'stroke-(color:--file-type-outline)',
}

const GLYPH_CLASS: Record<FileTypeVariant, string> = {
  outline: 'dark:text-[color-mix(in_oklab,currentColor_70%,white)]',
  light: 'dark:text-[color-mix(in_oklab,currentColor_70%,white)]',
  solid: 'text-[color:var(--file-type-glyph,var(--file-type-foreground))]',
  mono: '',
}

const LABEL_TEXT_CLASS: Record<FileTypeVariant, string> = {
  outline: 'text-(color:--file-type-foreground)',
  light: 'text-(color:--file-type-foreground)',
  solid:
    'max-w-[calc(200cqw/3)] text-[color:var(--file-type-glyph,var(--file-type-foreground))]',
  mono: 'text-(color:--file-type-foreground)',
}

const LABEL_CLASS: Record<FileTypeVariant, string> = {
  outline: 'bg-current',
  light: 'bg-current',
  solid:
    'left-1/6 w-2/3 px-[3cqw] text-[length:min(20.5cqw,calc(65.6cqw/(var(--file-type-chars)*0.8)))] @max-[21px]:px-0 @max-[21px]:text-[length:min(32.5cqw,5.8px,calc(66cqw/(var(--file-type-chars)*0.9)))]',
  mono: 'bg-current',
}

type FileTypeProps = Omit<ComponentProps<'span'>, 'children'> & {
  type?: FileTypeName | (string & {})

  variant?: FileTypeVariant

  size?: VariantProps<typeof fileTypeVariants>['size']

  label?: ReactNode

  glyph?: boolean

  icon?: ReactNode

  labelClassName?: string
}

type LabelStyle = CSSProperties & { '--file-type-chars': number }

function isDrawn(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false
}

function fileTypeName(resolved: ResolvedFileType, label: ReactNode): string {
  const spelled = resolved.label ? resolved.type.toUpperCase() : undefined

  const typeName = spelled
    ? `${spelled} file`
    : CATEGORY_NAMES[resolved.category]

  const customLabel = labelText(label) ?? ''
  const custom = customLabel.toUpperCase()

  return custom && custom !== resolved.label && custom !== spelled
    ? `${customLabel}, ${typeName}`
    : typeName
}

function FileTypePage({
  variant,
  glyph,
}: {
  variant: FileTypeVariant
  glyph: ReactNode
}) {
  return (
    <svg
      data-slot="file-type-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(
        'absolute inset-0 size-full overflow-visible [stroke-width:var(--file-type-stroke,max(1px,2.5cqw))] [--file-type-outline:var(--file-type-border,color-mix(in_oklab,var(--muted-foreground)_40%,transparent))] @max-[21px]:[--file-type-outline:var(--file-type-border,color-mix(in_oklab,var(--muted-foreground)_65%,transparent))]',
        '[--file-type-round:inline]',
        '[--file-type-square:none]',
      )}
    >
      <path
        {...STROKE}
        d={PAGE_PATH}
        className={cn(PAGE_CLASS[variant], ROUND)}
      />
      <path
        {...STROKE}
        d={PAGE_PATH_SQUARE}
        strokeLinejoin="miter"
        className={cn(PAGE_CLASS[variant], SQUARE)}
      />
      {variant === 'solid' ? (
        <>
          <path
            d={FLAP_PATH}
            className={cn('fill-white/30 stroke-none', ROUND)}
          />
          <path
            d={FLAP_PATH_SQUARE}
            className={cn('fill-white/30 stroke-none', SQUARE)}
          />
        </>
      ) : null}
      <path
        {...STROKE}
        d={FOLD_PATH}
        className={cn(FOLD_CLASS[variant], ROUND)}
      />
      <path
        {...STROKE}
        d={FOLD_PATH_SQUARE}
        strokeLinejoin="miter"
        className={cn(FOLD_CLASS[variant], SQUARE)}
      />
      {glyph ? (
        <g
          data-slot="file-type-glyph"
          stroke="currentColor"
          className={cn(
            'origin-[12px_15px] scale-75 @max-[21px]:scale-100',
            GLYPH_CLASS[variant],
          )}
        >
          {glyph}
        </g>
      ) : null}
    </svg>
  )
}

function FileTypeLabel({
  variant,
  text,
  labelClassName,
}: {
  variant: FileTypeVariant
  text: ReactNode
  labelClassName?: string
}) {
  const style: LabelStyle = {
    '--file-type-chars': labelText(text)?.length ?? 4,
  }

  return (
    <span
      data-slot="file-type-label"
      style={style}
      className={cn(
        'absolute top-(--file-type-label-y) left-[5%] flex h-(--file-type-label-h) max-w-[95%] items-center justify-center overflow-hidden rounded-[var(--file-type-radius,var(--file-type-label-radius,10cqw))] px-[var(--file-type-label-px,7cqw)] font-medium whitespace-nowrap',
        'text-[length:min(24cqw,calc((95cqw-2*var(--file-type-label-px,7cqw))/(var(--file-type-chars)*0.72)))] [--file-type-label-h:35%] [--file-type-label-y:45%]',
        'supports-[margin:round(1cap,1px)]:mt-[calc(round(nearest,calc(var(--file-type-label-y)+(var(--file-type-label-h)+1cap)/2),1px)-var(--file-type-label-y)-(var(--file-type-label-h)+1cap)/2)]',
        '@max-[21px]:px-[4cqw] @max-[21px]:text-[length:min(32.5cqw,5.8px,calc(87cqw/(var(--file-type-chars)*0.88)))] @max-[21px]:font-semibold @max-[21px]:[--file-type-label-h:45%] @max-[21px]:[--file-type-label-y:40%]',
        '[--file-type-label-radius:10cqw]',
        '[--file-type-label-px:7cqw]',
        LABEL_CLASS[variant],
        labelClassName,
      )}
    >
      <span
        className={cn(
          'max-w-[min(95cqw,calc(100%+2*max(0px,var(--file-type-label-px,7cqw)-7cqw)))] shrink-0 truncate py-[0.25em] [text-box:trim-both_cap_alphabetic] @max-[21px]:max-w-full',
          LABEL_TEXT_CLASS[variant],
        )}
      >
        {text}
      </span>
    </span>
  )
}

function FileType({
  type,
  variant = 'outline',
  size = 'default',
  label,
  glyph,
  icon,
  labelClassName,
  className,
  ...props
}: FileTypeProps) {
  const resolved = resolveFileType(type)

  const text = label !== undefined ? label : resolved.label
  const hasText = text !== undefined && text !== null && text !== ''
  const hasIcon = isDrawn(icon)
  const showLabel = hasText && !glyph && !hasIcon
  const glyphNode = showLabel || hasIcon ? null : GLYPHS[resolved.category]

  return (
    <span
      role="img"
      aria-label={fileTypeName(resolved, label)}
      data-slot="file-type"
      data-type={resolved.type}
      data-category={resolved.category}
      data-variant={variant}
      data-size={size}
      className={cn(
        fileTypeVariants({ size }),
        variant === 'mono' ? MONO : resolved.color,
        className,
      )}
      {...props}
    >
      <FileTypePage variant={variant} glyph={glyphNode} />
      {hasIcon ? (
        <span
          data-slot="file-type-custom-icon"
          aria-hidden="true"
          className={cn(
            'absolute top-[62.5%] left-1/2 flex size-[37.5cqw] -translate-1/2 items-center justify-center @max-[21px]:size-[50cqw] [&>svg]:size-full',
            GLYPH_CLASS[variant],
          )}
        >
          {icon}
        </span>
      ) : null}
      {showLabel ? (
        <FileTypeLabel
          variant={variant}
          text={text}
          labelClassName={labelClassName}
        />
      ) : null}
    </span>
  )
}

export {
  FILE_TYPE_CATEGORIES,
  FILE_TYPE_EXTENSION_NAMES,
  FileType,
  // react-doctor-disable-next-line react-doctor/only-export-components -- fileTypeVariants is the item's public variant contract, a value rather than a component; one registry item stays one file.
  fileTypeVariants,
  // react-doctor-disable-next-line react-doctor/only-export-components -- getFileType is the resolver the files list and the record inspector import, a value rather than a component; one registry item stays one file.
  getFileType,
  // react-doctor-disable-next-line react-doctor/only-export-components -- getFileTypeCategory is the item's public category resolver, a value rather than a component; one registry item stays one file.
  getFileTypeCategory,
  type FileTypeCategory,
  type FileTypeName,
  type FileTypeProps,
  type FileTypeVariant,
}
