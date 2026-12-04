import { z } from 'zod'

export const maxStateBytes = 4 * 1024 * 1024

const INTERNAL_PATH_RE = /^\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/?#-]*$/

const NOTICE_TONES = ['neutral', 'success', 'warning', 'danger', 'info']

const THEME_TOKENS = {
  '--sb-bg': '--background',
  '--sb-surface': '--card',
  '--sb-fg': '--foreground',
  '--sb-muted': '--muted-foreground',
  '--sb-border': '--border',
  '--sb-primary': '--primary',
  '--sb-primary-fg': '--primary-foreground',
  '--sb-success': '--success',
  '--sb-warning': '--warning',
  '--sb-danger': '--destructive',
  '--sb-info': '--info',
} as const satisfies Record<string, string>

export function readTheme() {
  const root = document.documentElement
  const styles = getComputedStyle(root)
  const tokens: Record<string, string> = {}

  for (const [name, source] of Object.entries(THEME_TOKENS)) {
    const value = styles.getPropertyValue(source).trim()

    if (value) tokens[name] = value
  }

  return {
    theme: root.dataset.theme === 'dark' ? 'dark' : 'light',
    tokens,
  }
}

const screenContextSchema = z.record(z.string(), z.unknown())

export type PluginScreenContext = z.infer<typeof screenContextSchema>

export const frameObjectSchema = z.record(z.string(), z.unknown())

const storedStateSchema = z.json()

const frameMessageSchema = z.discriminatedUnion('type', [
  z.object({ sb: z.literal(1), type: z.literal('ready') }),
  z.object({
    sb: z.literal(1),
    type: z.literal('resize'),
    height: z.number().finite(),
  }),
  z.object({ sb: z.literal(1), type: z.literal('table'), table: z.unknown() }),
  z.object({
    sb: z.literal(1),
    type: z.literal('emit'),
    name: z.string().max(40),
    payload: z.unknown(),
  }),
  z.object({
    sb: z.literal(1),
    type: z.literal('navigate'),
    path: z.string().max(500).regex(INTERNAL_PATH_RE),
  }),
  z.object({
    sb: z.literal(1),
    type: z.literal('notify'),
    text: z.string().max(300),
    tone: z.enum(NOTICE_TONES),
  }),
  z.object({ sb: z.literal(1), type: z.literal('state'), state: z.unknown() }),
  z.object({
    sb: z.literal(1),
    type: z.literal('host'),
    id: z.string().min(1),
    name: z.unknown(),
    input: z.unknown(),
  }),
  z.object({
    sb: z.literal(1),
    type: z.literal('call'),
    id: z.string().min(1),
    operation: z.string(),
    input: z.unknown(),
  }),
])

export type PluginFrameMessage = z.infer<typeof frameMessageSchema>

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This is the frame channel's decode boundary: `event.data` is whatever the sandbox posted, and the schema above decides whether it is a message.
export function parseFrameMessage(data: unknown): PluginFrameMessage | null {
  return frameMessageSchema.safeParse(data).data ?? null
}

export function readStoredState(storageKey: string | null) {
  if (!storageKey || typeof window === 'undefined') return undefined

  try {
    const raw = localStorage.getItem(storageKey)

    return raw === null
      ? undefined
      : storedStateSchema.safeParse(JSON.parse(raw)).data
  } catch {
    return undefined
  }
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- The state is the frame's own value, carried back to storage exactly as it arrived.
export function writeStoredState(storageKey: string | null, state: unknown) {
  if (!storageKey) return

  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    /* storage is off: the state lasts until the page closes */
  }
}

export interface FrameQuestion {
  operation: string
  detail?: string
  decide: (run: boolean) => void
}

export type FrameReply =
  { ok: true; output?: unknown } | { ok: false; error: string; code?: string }
