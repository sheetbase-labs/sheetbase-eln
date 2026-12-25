import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { PageHeader } from '#/components/ui/layout'
import type { DataClient } from '#/lib/data-client'
import { parseCreateContext } from '#/lib/create-context-search'
import type { CreateContextSearch } from '#/lib/create-context-search'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { FORM_READ_TIMEOUT_MS } from './-new-experiment-sources'
import { useNewExperimentForm } from './-new-experiment-form-model'
import {
  DetailsFieldSection,
  FormActionsSection,
  ProjectFieldSection,
  TitleFieldSection,
  StartOptionsSection,
} from './-new-experiment-form-sections'
import { StartFromFields } from './-new-experiment-start-from'
import { SectionHeading } from '#/components/ui/section-heading'

export { FORM_READ_TIMEOUT_MS }

export const Route = createFileRoute('/experiments/new')({
  validateSearch: (
    search,
  ): CreateContextSearch & {
    protocol?: string
    template?: string
    series?: string
  } => {
    const text = z.string().min(1).optional().catch(undefined)

    return {
      ...parseCreateContext(search),
      protocol: text.parse(search.protocol),
      template: text.parse(search.template),
      series: text.parse(search.series),
    }
  },
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: NewExperiment,
})

export function NewExperiment({ client }: { client?: DataClient } = {}) {
  const search = Route.useSearch()
  const form = useNewExperimentForm(search, client)

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    form.attemptCreate()

    // A refused field can be scrolled off a phone: bring the first one back.
    const root = event.currentTarget

    requestAnimationFrame(() => {
      const first = root.querySelector<HTMLElement>('[aria-invalid="true"]')

      first?.scrollIntoView({ block: 'center' })
      first?.focus({ preventScroll: true })
    })
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto">
      <PageHeader
        trail={form.trail}
        title={t('projects.newExperiment.title')}
      />
      <form
        className="flex w-full max-w-5xl flex-col gap-4 px-4 py-4 md:px-6"
        onSubmit={onSubmit}
      >
        <StartFromFields
          startFrom={form.startFrom}
          onChoose={form.chooseStart}
          effectiveProtocolVersionId={form.start.effectiveProtocolVersionId}
          protocolOptions={form.start.protocolOptions}
          templateError={form.start.templateError}
          templateId={form.templateId}
          templateOptions={form.start.templateOptions}
          templates={form.sources.templates.data ?? []}
          templatesLoading={form.sources.templates.isLoading}
          parameters={form.start.parameterRows}
          onParameter={form.setParameter}
        />
        <SectionHeading>
          {t('projects.newExperiment.detailsTitle')}
        </SectionHeading>
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          <TitleFieldSection form={form} />
          <ProjectFieldSection form={form} />
          <DetailsFieldSection form={form} />
        </div>
        <StartOptionsSection form={form} />
        <FormActionsSection form={form} />
      </form>
    </div>
  )
}
