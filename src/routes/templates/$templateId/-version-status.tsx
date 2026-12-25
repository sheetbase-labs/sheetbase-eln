import { Status } from '#/components/ui/status'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import { toneOf } from '#/lib/status-tone'
import { t } from '#/copy'

/** Only the version new records start from is green; the others are done with. */
export function VersionStatus({
  version,
  currentId,
  inUse,
}: {
  version: NotebookTemplateVersion
  currentId: string | undefined
  inUse: boolean
}) {
  if (version.lifecycle === 'draft')
    return (
      <Status tone={toneOf('draft')}>
        {t('library.templates.versions.draft')}
      </Status>
    )

  if (version.lifecycle === 'retired')
    return (
      <Status tone={toneOf('retired')}>
        {t('library.templates.versions.retired')}
      </Status>
    )

  if (version.id === currentId)
    return (
      <Status tone={toneOf('published')}>
        {t('library.templates.versions.current')}
      </Status>
    )

  return (
    <Status tone={toneOf('superseded')}>
      {inUse
        ? t('library.templates.versions.publishedStillInUse')
        : t('library.templates.versions.published')}
    </Status>
  )
}
