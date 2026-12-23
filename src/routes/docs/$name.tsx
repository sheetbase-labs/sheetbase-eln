import { createFileRoute, redirect } from '@tanstack/react-router'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { PageHeader } from '#/components/ui/layout'

const DOC_PATHS = new Map([
  ['deployment', 'docs/operations/deployment.md'],
  ['recovery', 'docs/operations/recovery.md'],
  ['security', 'docs/operations/security.md'],
  ['performance', 'docs/subsystems/performance.md'],
  ['observability', 'docs/operations/observability.md'],
  ['administration', 'docs/subsystems/administration.md'],
])

export const Route = createFileRoute('/docs/$name')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    if (!context.workspace) throw redirect({ to: '/' })

    return { context }
  },
  loader: async ({ params }) => {
    const name = params.name

    const relativePath = DOC_PATHS.get(name)

    if (!relativePath) {
      return { name, html: null, known: false }
    }

    const [fs, path] = await Promise.all([
      import('node:fs'),
      import('node:path'),
    ])

    const filePath = path.resolve(process.cwd(), relativePath)

    try {
      const content = fs.readFileSync(filePath, 'utf-8')

      const { marked } = await import('marked')
      const html = marked.parse(content, { async: false })

      return { name, html, known: true }
    } catch {
      return { name, html: null, known: true }
    }
  },
  component: DocPage,
})

const DOC_TITLES = new Map([
  ['deployment', t('settings.docs.deployment')],
  ['recovery', t('settings.docs.recovery')],
  ['security', t('settings.docs.security')],
  ['performance', t('settings.docs.performance')],
  ['observability', t('settings.docs.observability')],
  ['administration', t('settings.docs.administration')],
])

const SETTINGS_TRAIL = [
  {
    label: t('settings.docsName.settings'),
    link: { to: '/settings' as const },
  },
]

function DocPage() {
  const { name, html, known } = Route.useLoaderData()
  const title = DOC_TITLES.get(name) ?? name

  if (!html) {
    return (
      <div>
        <PageHeader
          trail={SETTINGS_TRAIL}
          title={known ? title : t('settings.docsName.documentFound')}
        />
        <p className="mx-auto max-w-4xl px-4 py-8 text-prose text-fg-muted md:px-8">
          {known
            ? t('settings.docsName.documentAvailableCurrent')
            : t('settings.docsName.documentNamedCheck', { name })}
        </p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader trail={SETTINGS_TRAIL} title={title} />
      <div className="mx-auto max-w-4xl px-4 py-8 md:px-8">
        <div
          className="prose prose-sm dark:prose-invert max-w-none [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_code]:rounded [&_code]:bg-surface-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-caption [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:bg-surface-muted/30 [&_pre]:p-3"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  )
}
