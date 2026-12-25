import { useEffect, useState } from 'react'

import { CodeBlock } from '#/components/ui/code-block'
import { Section, DescriptionList } from '#/components/ui/layout'
import { rich, t } from '#/copy'
import { apiExampleCommand } from './api-example-data'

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
      <CodeBlock
        code={command}
        label={t('settings.apiExample.exampleRequest')}
      />
    </Section>
  )
}
