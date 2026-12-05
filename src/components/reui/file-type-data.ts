import type { ReactNode } from 'react'
import { cva } from 'class-variance-authority'
import { z } from 'zod'

export type FileTypeCategory =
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

export const CATEGORY_NAMES: Record<FileTypeCategory, string> = {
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

export const FILE_TYPE_CATEGORIES = [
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

export type FileTypeName =
  FileTypeExtensionName | (typeof FILE_TYPE_CATEGORIES)[number]

// SAFETY: `Object.keys` types its result as `string[]`, but it reads the keys

export const FILE_TYPE_EXTENSION_NAMES = Object.keys(
  FILE_TYPE_EXTENSIONS,
) as FileTypeExtensionName[]

export type ResolvedFileType = {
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

export function labelText(label: ReactNode): string | null {
  return z.string().safeParse(label).data ?? null
}

export function resolveFileType(type?: string): ResolvedFileType {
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

export function getFileType(value: string): FileTypeName | (string & {}) {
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

export function getFileTypeCategory(type?: string): FileTypeCategory {
  return resolveFileType(type).category
}

export const fileTypeVariants = cva(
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
