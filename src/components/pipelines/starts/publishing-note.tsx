import { Link } from '@tanstack/react-router'

import { t } from '#/copy'
import { buttonVariants } from '#/components/ui/button'
import { SectionHeading } from '#/components/ui/section-heading'

export function PublishingNote({
  pipelineId,
  waiting,
}: {
  pipelineId: string
  waiting: boolean
}) {
  return (
    <section>
      <SectionHeading as="h3" level="small" className="mb-1.5">
        {t('features.pipelineStarts.aside.publishing')}
      </SectionHeading>
      <div className="note" style={{ marginTop: 0 }}>
        {waiting
          ? t('features.pipelineStarts.aside.publishingWaiting')
          : t('features.pipelineStarts.aside.publishingBody')}
      </div>
      <div style={{ marginTop: 8 }}>
        <Link
          className={buttonVariants({ size: 'sm' })}
          to="/pipelines/$pipelineId/activity"
          params={{ pipelineId }}
        >
          {t('features.pipelineStarts.aside.openActivity')}
        </Link>
      </div>
    </section>
  )
}
