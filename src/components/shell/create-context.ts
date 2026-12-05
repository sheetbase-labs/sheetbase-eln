export interface CreateContext {
  project?: string
  experiment?: string
  sample?: string
  dataset?: string
}

const SEGMENT_TO_KEY = new Map<string, keyof CreateContext>([
  ['projects', 'project'],
  ['experiments', 'experiment'],
  ['samples', 'sample'],
  ['datasets', 'dataset'],
])

export function createContextFromPath(pathname: string): CreateContext {
  const [segment, id] = pathname.split('/').filter(Boolean)

  const key = SEGMENT_TO_KEY.get(segment)

  if (!key || !id || id === 'new') return {}

  return { [key]: decodeURIComponent(id) }
}

export function createMenuSearch(pathname: string) {
  const context = createContextFromPath(pathname)
  const returnTo = Object.keys(context).length > 0 ? pathname : undefined

  return {
    experiment: {
      project: context.project,
      sample: context.sample,
      returnTo,
    },
    sample: {
      new: true as const,
      project: context.project,
      experiment: context.experiment,
      returnTo,
    },
    sheet: {
      project: context.project,
      experiment: context.experiment,
      returnTo,
    },
    import: {
      project: context.project,
      experiment: context.experiment,
      dataset: context.dataset,
      returnTo,
    },
  }
}
