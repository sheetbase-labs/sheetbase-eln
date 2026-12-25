import { SemanticHitsTable } from '#/components/search/semantic-hits'
import { PluginHitsTable } from '#/components/search/plugin-hits'
import type { SemanticHit } from '#/lib/ai-embeddings'
import type { PluginSearchHit } from '#/lib/extensions/plugin-search.server'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

export function MeaningSection({
  pending,
  extras,
  used,
  message,
}: {
  pending: boolean
  extras: SemanticHit[]
  used: boolean | undefined
  message: string | undefined
}) {
  return (
    <section
      className="mt-6 flex flex-col gap-2 last:mb-6"
      aria-label={t('projects.searchMeaning.heading')}
      data-testid="search-by-meaning"
    >
      <div className="flex flex-col px-4 md:flex-row md:items-baseline md:gap-2 md:px-6">
        <SectionHeading level="small" className="text-body font-medium">
          {t('projects.searchMeaning.heading')}
        </SectionHeading>
        <span className="text-label text-fg-muted">
          {t('projects.searchMeaning.headingNote')}
        </span>
      </div>
      {pending ? null : extras.length > 0 ? (
        <div
          className="shrink-0"
          style={{
            height: Math.min(extras.length * 46 + 48, 460),
          }}
        >
          <SemanticHitsTable
            hits={extras}
            label={t('projects.searchMeaning.heading')}
          />
        </div>
      ) : (
        <p className="m-0 px-4 text-label text-fg-muted md:px-6">
          {used === false ? message : t('projects.searchMeaning.nothingYet')}
        </p>
      )}
    </section>
  )
}

export function PluginsSection({
  pending,
  hits,
  problems,
}: {
  pending: boolean
  hits: PluginSearchHit[]
  problems: string[]
}) {
  return (
    <section
      className="mt-6 flex flex-col gap-2 last:mb-6"
      aria-label={t('plugins.search.heading')}
      data-testid="search-by-plugins"
    >
      <div className="flex flex-col px-4 md:flex-row md:items-baseline md:gap-2 md:px-6">
        <SectionHeading level="small" className="text-body font-medium">
          {t('plugins.search.heading')}
        </SectionHeading>
        <span className="text-label text-fg-muted">
          {t('plugins.search.headingNote')}
        </span>
      </div>
      {pending ? null : hits.length > 0 ? (
        <div
          className="shrink-0"
          style={{
            height: Math.min(hits.length * 46 + 48, 460),
          }}
        >
          <PluginHitsTable hits={hits} label={t('plugins.search.heading')} />
        </div>
      ) : (
        <p className="m-0 px-4 text-label text-fg-muted md:px-6">
          {t('plugins.search.nothing')}
        </p>
      )}
      {problems.map((problem) => (
        <p
          key={problem}
          className="m-0 px-4 text-label text-warning-text md:px-6"
        >
          {problem}
        </p>
      ))}
    </section>
  )
}
