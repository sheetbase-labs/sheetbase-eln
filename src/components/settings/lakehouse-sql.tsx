import { useQuery } from '@tanstack/react-query'

import { Section } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { CheckRow } from '#/components/settings/settings-page'
import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { createDataClient } from '#/lib/data-client'
import { describeConnectorsError } from '#/lib/connectors/client'
import {
  fetchLakehouseSettings,
  remoteKeys,
  setLakehouseSql,
} from '#/lib/pipelines/remote/client'
import type { LakehouseSettings } from '#/lib/pipelines/remote/client'
import { t } from '#/copy'

const dataClient = createDataClient()

export function LakehouseSqlSection({
  workspaceId,
  canManage,
  dataAccess,
}: {
  workspaceId: string
  canManage: boolean
  dataAccess: boolean
}) {
  const settings = useQuery({
    queryKey: [...remoteKeys.lakehouse, workspaceId],
    queryFn: () => fetchLakehouseSettings(dataClient, workspaceId),
  })

  const toggle = useInstantSetting<LakehouseSettings, boolean>({
    queryKey: [...remoteKeys.lakehouse, workspaceId],
    apply: (data, enabled) => ({ ...data, enabled }),
    save: (enabled) => setLakehouseSql(dataClient, workspaceId, enabled),
    onSaved: () => toast(t('features.pipelineRemote.settings.lakeSaved')),
    describeError: describeConnectorsError,
  })

  const editable = canManage && dataAccess

  return (
    <Section
      title={t('features.pipelineRemote.settings.lakeTitle')}
      description={t('features.pipelineRemote.settings.lakeHint')}
    >
      <CheckRow
        title={t('features.pipelineRemote.settings.lakeSwitch')}
        body={
          settings.data && !settings.data.lakeEnabled
            ? t('features.pipelineRemote.settings.lakeNeedsOpenTables')
            : settings.data
              ? t('features.pipelineRemote.settings.lakeTables', {
                  n: settings.data.tableCount,
                })
              : ''
        }
        checked={settings.data?.enabled === true}
        disabled={!editable || settings.isPending}
        onCheckedChange={(v) => toggle.run(v)}
      />
    </Section>
  )
}
