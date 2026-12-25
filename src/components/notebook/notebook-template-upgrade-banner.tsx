import { rich, t } from '#/copy'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Banner } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import type { DataClient } from '#/lib/data-client'
import {
  fetchNotebookTemplate,
  fetchNotebookTemplateVersion,
  fetchNotebookTemplateVersions,
  notebookTemplateDataClient,
} from '#/lib/notebook-template-data'
import { notebookTemplateUpgradeAvailability } from '#/lib/reuse-upgrade'

export function NotebookTemplateUpgradeBanner({
  recordId,
  pinnedVersionId,
  client = notebookTemplateDataClient,
}: {
  recordId: string

  pinnedVersionId: string | null | undefined
  client?: DataClient
}) {
  const version = useQuery({
    queryKey: ['notebook-template-version', pinnedVersionId],
    enabled: Boolean(pinnedVersionId),
    queryFn: () => fetchNotebookTemplateVersion(pinnedVersionId!, client),
  })

  const templateId = version.data?.templateId ?? null

  const template = useQuery({
    queryKey: ['notebook-template', templateId],
    enabled: Boolean(templateId),
    queryFn: () => fetchNotebookTemplate(templateId!, client),
  })

  const versions = useQuery({
    queryKey: ['notebook-template-versions', templateId],
    enabled: Boolean(templateId),
    queryFn: () => fetchNotebookTemplateVersions(templateId!, client),
  })

  const availability = notebookTemplateUpgradeAvailability(
    version.data
      ? { id: version.data.id, version: version.data.version }
      : null,
    versions.data ?? [],
  )

  const latest = availability.latestVersion

  if (
    availability.status !== 'upgrade-available' ||
    !latest ||
    !version.data ||
    !templateId
  ) {
    return null
  }

  const name =
    template.data?.name ??
    t('notebook.notebookTemplateUpgradeBanner.notebookTemplate')

  return (
    <Banner
      className="max-md:px-3"
      action={
        <Button
          size="sm"
          variant="secondary"
          data-print-hide
          nativeButton={false}
          render={
            <Link
              to="/templates/$templateId/update"
              params={{ templateId }}
              search={{ record: recordId }}
            />
          }
        >
          {t('notebook.notebookTemplateUpgradeBanner.reviewVVersion', {
            version: latest.version,
          })}
        </Button>
      }
    >
      {rich('notebook.notebookTemplateUpgradeBanner.newVersion', {
        name: <b className="font-semibold">{name}</b>,
        latest: latest.version,
      })}{' '}
      <span className="max-md:hidden">
        {t('notebook.notebookTemplateUpgradeBanner.staysOnVersion', {
          current: version.data.version,
        })}
      </span>
    </Banner>
  )
}
