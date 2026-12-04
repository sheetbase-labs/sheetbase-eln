import { z } from 'zod'

export const WORKSPACE_TOOL_NAME = 'sheetbase.workspace.open'
export const COMPOSE_WORKSPACE_EVENT = 'sheetbase:assistant-workspace'

export const MAX_WORKSPACE_PANES = 4

const RECORD_ROUTES = [
  'experiments',
  'samples',
  'materials',
  'protocols',
  'instruments',
  'datasets',
  'sheets',
  'analysis',
  'records',
] as const

const LIST_ONLY_ROUTES = [
  'schedule',
  'requests',
  'shipments',
  'plates',
  'incidents',
  'registry',
  'inbox',
  'projects',
  'reports',
  'pipelines',
  'stocktake',
] as const

const LIST_ROUTES = [
  'experiments',
  'samples',
  'materials',
  'protocols',
  'instruments',
  'datasets',
  'analysis',
  ...LIST_ONLY_ROUTES,
] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const workspaceRequestSchema = z.strictObject({
  pages: z
    .array(
      z.strictObject({
        route: z.enum([...RECORD_ROUTES, ...LIST_ONLY_ROUTES]),
        id: z.string().regex(UUID).optional(),
        title: z.string().max(80).optional(),
      }),
    )
    .min(1)
    .max(MAX_WORKSPACE_PANES),
  layout: z
    .enum(['columns-2', 'columns-3', 'primary-context', 'rows-2'])
    .optional(),
  newWorkspace: z.boolean().optional(),
  name: z.string().max(60).optional(),
})

export interface WorkspaceComposeRequest {
  pages: Array<{ href: string; title?: string }>
  layout?: 'columns-2' | 'columns-3' | 'primary-context' | 'rows-2'
  newWorkspace: boolean
  name?: string
}

export function parseWorkspaceRequest(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- The assistant's tool call arrives as raw JSON; `workspaceRequestSchema.safeParse` below is the decode, and nothing above it reads the value.
  args: unknown,
): WorkspaceComposeRequest | null {
  const parsed = workspaceRequestSchema.safeParse(args)

  if (!parsed.success) return null
  const pages: WorkspaceComposeRequest['pages'] = []

  for (const page of parsed.data.pages) {
    if (page.id === undefined) {
      if (!LIST_ROUTES.some((route) => route === page.route)) return null
      pages.push({ href: `/${page.route}`, title: page.title })
    } else {
      if (LIST_ONLY_ROUTES.some((route) => route === page.route)) {
        return null
      }

      pages.push({ href: `/${page.route}/${page.id}`, title: page.title })
    }
  }

  return {
    pages,
    layout: parsed.data.layout,
    newWorkspace: parsed.data.newWorkspace === true,
    name: parsed.data.name,
  }
}

export function requestAssistantWorkspace(request: WorkspaceComposeRequest) {
  window.dispatchEvent(
    new CustomEvent(COMPOSE_WORKSPACE_EVENT, { detail: request }),
  )
}

export function registerAssistantWorkspace(
  compose: (request: WorkspaceComposeRequest) => void,
) {
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return
    // SAFETY: requestAssistantWorkspace above is the only dispatcher of COMPOSE_WORKSPACE_EVENT, and its detail is its own WorkspaceComposeRequest argument.
    compose(event.detail as WorkspaceComposeRequest)
  }

  window.addEventListener(COMPOSE_WORKSPACE_EVENT, listener)

  return () => window.removeEventListener(COMPOSE_WORKSPACE_EVENT, listener)
}
