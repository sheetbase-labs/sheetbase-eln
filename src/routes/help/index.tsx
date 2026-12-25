import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import {
  helpArticles,
  guides,
  helpFlow,
  helpTopics,
} from '#/components/help/help-content'
import { useShortcuts } from '#/components/shortcuts/shortcut-provider'
import { ShortcutKeys } from '#/components/shortcuts/shortcuts-dialog'
import { Input } from '#/components/ui/input'
import { Button } from '#/components/ui/button'
import { Kbd } from '#/components/ui/kbd'
import { EmptyState } from '#/components/ui/empty-state'
import { Section, PageHeader } from '#/components/ui/layout'
import { Icon } from '#/components/icons'
import { Dot } from '#/components/ui/status'
import { statusLadder } from '#/components/ui/status-ladder'
import { CATEGORY_TONES } from '#/lib/record-workflows'
import { ladderTone } from '#/lib/status-words'
import { useRecordWorkflow } from '#/lib/use-record-workflow'

import { ReleaseCard } from '../help'
import { rich, t } from '#/copy'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

const helpSearchSchema = z.object({
  q: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/help/')({
  validateSearch: (search): { q?: string } => helpSearchSchema.parse(search),
  component: HelpCentre,
})

function HelpCentre() {
  const { q = '' } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { registry } = useShortcuts()

  const topShortcuts = registry
    .inScope('global')
    .filter((definition) => !definition.id.startsWith('go-'))

  const workflow = useRecordWorkflow('experiment')
  const [query, setQuery] = useState(q)
  const term = q.trim().toLowerCase()

  const hits = term
    ? helpArticles.filter((a) =>
        `${a.title} ${a.summary} ${a.terms}`.toLowerCase().includes(term),
      )
    : []

  const flow = workflow.data
    ? [...workflow.data.statuses]
        .sort((a, b) => a.position - b.position)
        .map((status) => ({
          tone: ladderTone(status.key) ?? CATEGORY_TONES[status.category],
          label: status.label,
        }))
    : helpFlow

  return (
    <div className="flex flex-col">
      <PageHeader
        className="bg-surface-muted pb-6 pt-5 md:px-8"
        title={t('settings.help.index.help')}
        notice={
          <>
            <p className="m-0 text-body text-fg-muted">
              {t('settings.help.index.guidesSheetbaseRelease')}
            </p>
            <form
              role="search"
              className="mt-3.5 flex max-w-[600px] gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void navigate({
                  search: { q: query.trim() || undefined },
                  replace: true,
                })
              }}
            >
              <div className="relative min-w-0 flex-1">
                <Icon
                  name="search"
                  size={16}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
                />
                <Input
                  aria-label={t('settings.help.index.searchHelp')}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('settings.help.index.searchHelpEPlaceholder')}
                  className="h-9 pl-8 max-md:h-11"
                />
              </div>
              <Button type="submit">{t('common.actions.search')}</Button>
            </form>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-8 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex min-w-0 flex-col gap-8">
          {term ? (
            <Section
              title={t('settings.help.index.results', { q })}
              count={hits.length}
              action={
                hits.length ? (
                  <Link to="/help" className="text-label">
                    {t('settings.help.index.clearSearch')}
                  </Link>
                ) : undefined
              }
            >
              {hits.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {hits.map((a) => (
                    <li
                      key={a.id}
                      className="border-b border-border-subtle last:border-b-0"
                    >
                      <Link
                        {...a.link}
                        className="flex flex-col gap-0.5 py-2.5 text-fg no-underline hover:text-fg hover:no-underline [&:hover_.t]:underline"
                      >
                        <span className="text-label text-fg-muted">
                          {a.section}
                        </span>
                        <span className="t text-body font-medium text-link">
                          {a.title}
                        </span>
                        <span className="text-label text-fg-muted">
                          {a.summary}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon="search"
                  className="py-3"
                  title={t('settings.help.index.helpArticlesMatch')}
                  description={rich('settings.help.index.emptySearchHint', {
                    link: (text) => <a href="#support">{text}</a>,
                  })}
                  action={
                    <Link to="/help" className="text-label">
                      {t('settings.help.index.clearSearch')}
                    </Link>
                  }
                />
              )}
            </Section>
          ) : null}

          <Section title={t('settings.help.index.gettingStarted')}>
            <Card tone="plain" className="p-0">
              <ol className="m-0 flex list-none flex-col p-0">
                {guides.map((g, i) => (
                  <li
                    key={g.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border-subtle px-3 py-2 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex items-baseline gap-2">
                        <span className="text-label text-fg-muted">
                          {t('settings.help.index.step', { n: i + 1 })}
                        </span>
                        <SectionHeading as="h3" level="group">
                          {g.title}
                        </SectionHeading>
                        <span className="num text-label text-fg-muted">
                          {g.time}
                        </span>
                      </div>
                      <p className="m-0 text-label text-fg-muted">
                        {g.steps.join(' · ')}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      nativeButton={false}
                      render={<Link {...g.link} />}
                    >
                      {g.linkLabel}
                    </Button>
                  </li>
                ))}
              </ol>
            </Card>
          </Section>

          <Section
            title={t('settings.help.index.howRecordsWork')}
            action={
              <Link to="/help/records" className="text-label text-link">
                {t('settings.help.index.readGuide')}
              </Link>
            }
          >
            <Card tone="plain" className="flex flex-col gap-3">
              <ol
                aria-label={t('settings.help.index.recordStatesAria')}
                className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-2 p-0 text-label"
              >
                {flow.map((f, i) => (
                  <li key={f.label} className="flex items-center gap-1.5">
                    <span className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border bg-surface px-2">
                      <Dot tone={f.tone} />
                      {f.label}
                    </span>
                    {i < flow.length - 1 ? (
                      <Icon
                        name="chevronRight"
                        size={12}
                        className="text-fg-muted"
                      />
                    ) : null}
                  </li>
                ))}
              </ol>
              <ul
                aria-label={t('settings.help.index.statusDotsAria')}
                className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-1 p-0 text-label sm:grid-cols-2"
              >
                {statusLadder.map((l) => (
                  <li key={l.tone} className="flex items-center gap-1.5">
                    <Dot tone={l.tone} />
                    <span className="font-semibold">{l.name}</span>
                    <span className="text-fg-muted">{l.meaning}</span>
                  </li>
                ))}
              </ul>
              <p className="m-0 text-body leading-5 text-fg-muted">
                {t('settings.help.index.everyExperimentDataset')}
              </p>
              <ul className="m-0 grid list-none grid-cols-1 gap-x-6 p-0 md:grid-cols-2">
                {helpTopics.map((tp) => (
                  <li
                    key={tp.label}
                    className="border-t border-border-subtle py-2"
                  >
                    <Link
                      to="/help/records"
                      hash={tp.hash}
                      className="text-body font-medium text-link"
                    >
                      {tp.label}
                    </Link>
                    <span className="block text-label text-fg-muted">
                      {tp.text}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </Section>

          <Section
            title={t('settings.help.index.keyboardShortcuts')}
            action={
              <Link to="/help/shortcuts" className="text-label text-link">
                {t('settings.help.index.shortcuts')}
              </Link>
            }
          >
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              {topShortcuts.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 border-b border-border-subtle py-1.5 text-body"
                >
                  <span>{s.description}</span>
                  <ShortcutKeys bindings={s.keys} platform="mac" />
                </div>
              ))}
            </div>
            <p className="m-0 text-label text-fg-muted">
              {rich('settings.help.index.shortcutsHint', {
                key: <Kbd>?</Kbd>,
              })}
            </p>
          </Section>

          <SupportSection />
        </div>

        <aside
          aria-label={t('settings.help.index.aboutReleaseAria')}
          className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start"
        >
          <ReleaseCard />
          <Card
            render={<section />}
            tone="plain"
            className="flex flex-col gap-1.5 text-label leading-[18px]"
          >
            <SectionHeading level="small">
              {t('settings.help.index.support')}
            </SectionHeading>
            <a href="#support">{t('settings.help.index.contactSupport')}</a>
          </Card>
        </aside>
      </div>
    </div>
  )
}

function SupportSection() {
  return (
    <Section
      title={
        <span id="support">{t('settings.help.index.contactSupport')}</span>
      }
    >
      <p className="m-0 text-body text-fg-muted">
        {t('settings.help.index.contactServiceDesk')}
      </p>
    </Section>
  )
}
