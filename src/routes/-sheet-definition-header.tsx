import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { PageHeader } from '#/components/ui/layout'
import { LifecycleMenu } from '#/components/models/lifecycle-menu'
import { Select } from '#/components/ui/select'
import type { SheetDefinitionVersion } from '#/lib/sheet-definition-data'
import { t } from '#/copy'

export function SheetDefinitionHeader({
  name,
  returnTo,
  version,
  versions,
  definitionLifecycle,
  failed,
  canPublish,
  canRetire,
  onPickVersion,
  onPublish,
  onRetire,
  onRestore,
}: {
  name: string
  returnTo: string | undefined
  version: SheetDefinitionVersion | undefined
  versions: readonly SheetDefinitionVersion[] | undefined
  definitionLifecycle: string | undefined
  failed: boolean
  canPublish: boolean
  canRetire: boolean
  onPickVersion: (versionId: string) => void
  onPublish: () => void
  onRetire: () => Promise<unknown>
  onRestore: () => Promise<unknown>
}) {
  return (
    <PageHeader
      title={name}
      trail={
        returnTo
          ? [
              {
                label: (
                  <Link to={returnTo} className="text-link">
                    {t('notebook.sheetDefinitionPage.backToSourceSheet')}
                  </Link>
                ),
              },
              { label: t('notebook.sheetDefinitionPage.title') },
            ]
          : undefined
      }
      meta={
        version && !failed ? (
          <>
            <label className="flex items-center gap-2">
              {t('notebook.sheetDefinitionPage.version')}
              <Select
                size="sm"
                className="w-44"
                value={version.id}
                onChange={(event) => onPickVersion(event.target.value)}
              >
                {versions?.map((item) => (
                  <option key={item.id} value={item.id}>
                    v{item.version} · {item.lifecycle}
                  </option>
                ))}
              </Select>
            </label>
            <span>
              {t('notebook.sheetDefinitionPage.definitionLifecycle', {
                lifecycle: definitionLifecycle ?? '',
              })}
            </span>
          </>
        ) : null
      }
      actions={
        <>
          {!failed && version?.lifecycle === 'draft' && canPublish ? (
            <Button variant="primary" onClick={onPublish}>
              {t('notebook.sheetDefinitionPage.publishVersionVersion', {
                version: version.version,
              })}
            </Button>
          ) : null}
          {!failed && canRetire && definitionLifecycle ? (
            <LifecycleMenu
              noun={t('notebook.sheetDefinitionPage.layoutNoun')}
              retired={definitionLifecycle === 'retired'}
              consequence={t('notebook.sheetDefinitionPage.retireConsequence')}
              onRetire={onRetire}
              onRestore={onRestore}
            />
          ) : null}
        </>
      }
    />
  )
}
