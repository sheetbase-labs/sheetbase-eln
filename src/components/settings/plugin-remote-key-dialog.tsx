import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Secret } from '#/components/ui/secret'
import { t } from '#/copy'

export interface RemoteKey {
  name: string
  address: string
  secret: string
}

/** Shows a plugin's signing key once, when it is made. */
export function PluginRemoteKeyDialog({
  remoteKey,
  onClose,
}: {
  remoteKey: RemoteKey
  onClose: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('plugins.admin.install.keyTitle', { name: remoteKey.name })}
          description={t('plugins.admin.install.keyIntro', {
            address: remoteKey.address,
          })}
        />
        <DialogBody>
          <Secret value={remoteKey.secret} />
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t('plugins.admin.install.keyDone')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
