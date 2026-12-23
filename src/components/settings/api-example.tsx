import { useEffect, useState } from 'react'

import { CopyButton } from '#/components/ui/copy-button'
import { Section, DescriptionList } from '#/components/ui/layout'
import { rich, t } from '#/copy'
import { apiExampleCommand } from './api-example-data'
import { Card } from '#/components/ui/card'

export { apiExampleCommand } from './api-example-data'

export function ApiExample() {
  const [origin, setOrigin] = useState('https://your-workspace.example')
  useEffect(() => setOrigin(window.location.origin), [])
  const command = apiExampleCommand(origin)

  return (
    <Section
      title={t('settings.apiExample.useToken')}
      description={rich('settings.apiExample.useTokenIntro', {
        variable: (
          <span className="mono">
            {t('settings.apiExample.sheetbaseToken')}
          </span>
        ),
      })}
    >
      <DescriptionList
        labelWidth={112}
        items={[
          [
            t('settings.apiExample.restProxy'),
            <code>{t('settings.apiExample.apiDb', { table: '{table}' })}</code>,
          ],
          [
            t('settings.apiExample.mcpServer'),
            <>
              <code>{t('settings.apiExample.postApiMcp')}</code>
              {t('settings.apiExample.jsonRpc')}
            </>,
          ],
        ]}
      />
      <div className="relative">
        <Card
          render={<pre />}
          tone="muted"
          className="m-0 overflow-auto rounded-md border-border-subtle pr-20 text-label"
        >
          <code>{command}</code>
        </Card>
        <CopyButton
          value={command}
          aria-label={t('settings.apiExample.copyExampleRequestAria')}
          className="absolute top-2 right-2"
        >
          {t('common.actions.copy')}
        </CopyButton>
      </div>
    </Section>
  )
}
