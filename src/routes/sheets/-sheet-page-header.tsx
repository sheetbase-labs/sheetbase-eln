import { useState } from 'react'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { MoveToFolderDialog } from '#/components/folders/move-to-folder-dialog'
import { PageHeader } from '#/components/ui/layout'
import { CopyButton } from '#/components/ui/copy-button'
import { FavouriteMenuItem } from '#/components/favourites/favourite-menu-item'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import type { Crumb } from '#/components/ui/breadcrumb'
import type { SheetInstance } from '#/lib/sheet-instance-data'

export function SheetPageHeader({
  trail,
  instance,
  sheetId,
  canFile = false,
}: {
  trail: Crumb[]
  instance: SheetInstance | null
  sheetId: string
  canFile?: boolean
}) {
  const [filing, setFiling] = useState(false)
  const movable = canFile && instance?.lifecycle === 'active'

  return (
    <>
      <PageHeader
        trail={trail}
        title={instance?.name ?? t('notebook.sheetPage.sheetLabel')}
        meta={
          <>
            {instance?.displayId ? (
              <span className="mono">{instance.displayId}</span>
            ) : null}
            <span>
              {instance ? `v${instance.revision}` : t('common.states.loading')}
            </span>
            {instance?.sourceDefinitionVersionId ? (
              <span className="max-lg:hidden">
                {t('notebook.sheetPage.fromATemplate')}
              </span>
            ) : (
              <span className="max-lg:hidden">
                {t('notebook.sheetPage.adHocSheet')}
              </span>
            )}
          </>
        }
        actions={
          <>
            <FavouriteToggle
              kind="sheet"
              objectId={sheetId}
              className="max-md:hidden"
            />
            {/* NAV-02 Share: the control reports the actual outcome — claiming
              "Link copied" when nothing reached the clipboard would leave the
              user with an empty paste and no explanation. */}
            <CopyButton
              value={() => window.location.href}
              copiedMessage={t('notebook.sheetPage.linkCopied')}
              failedMessage={t('notebook.sheetPage.couldNotCopyTheLink')}
              size="md"
              variant="secondary"
            >
              {t('common.actions.share')}
            </CopyButton>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="secondary"
                    icon="more"
                    className={movable ? undefined : 'md:hidden'}
                    aria-label={t('notebook.sheetPage.moreActions')}
                    title={t('notebook.sheetPage.moreActions')}
                  />
                }
              />
              <DropdownMenuContent align="end" className="min-w-[200px]">
                {movable ? (
                  <DropdownMenuItem
                    icon="folder"
                    onClick={() => setFiling(true)}
                  >
                    {t('folders.moveTo.menu')}
                  </DropdownMenuItem>
                ) : null}
                <FavouriteMenuItem kind="sheet" objectId={sheetId} />
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {instance ? (
        <MoveToFolderDialog
          open={filing}
          onOpenChange={setFiling}
          target={{
            kind: 'sheet_instance',
            id: sheetId,
            name: instance.name,
            projectId: instance.projectId,
          }}
        />
      ) : null}
    </>
  )
}
