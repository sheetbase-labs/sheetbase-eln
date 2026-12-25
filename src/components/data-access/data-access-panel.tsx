import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'

import { CodeBlock } from '#/components/ui/code-block'
import { CopyButton } from '#/components/ui/copy-button'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '#/components/ui/popover'
import { Icon } from '#/components/icons'
import { Tabs } from '#/components/ui/tabs'
import {
  apiRoute,
  dataAccessSnippets,
  resolveDataAccessHandle,
} from '#/lib/data-access-handles'
import { useReportingNames } from '#/lib/data-access-names'
import type { DataAccessHandle } from '#/lib/data-access-handles'
import { t } from '#/copy'
import { DescriptionList } from '#/components/ui/layout'

function handleRow(
  label: string,
  value: string,
  copyLabel: string,
): [React.ReactNode, React.ReactNode] {
  return [
    label,
    <div key="value" className="flex items-center gap-2">
      <code
        className="mono min-w-0 flex-1 truncate text-caption font-normal"
        title={value}
      >
        {value}
      </code>
      <CopyButton value={value} aria-label={copyLabel} />
    </div>,
  ]
}

export function DataAccessPanel({ handle }: { handle: DataAccessHandle }) {
  const [origin, setOrigin] = useState('https://your-workspace.example')
  useEffect(() => setOrigin(window.location.origin), [])
  const [tab, setTab] = useState('curl')
  const snippets = dataAccessSnippets(handle, origin)
  const active = snippets.find((snippet) => snippet.id === tab) ?? snippets[0]
  const route = apiRoute(handle)

  return (
    <div className="flex w-[34rem] max-w-[calc(100vw-2rem)] flex-col gap-3 p-4">
      <PopoverTitle className="m-0 text-body font-semibold">
        {t('settings.dataAccessDataAccessPanel.dataAccess', {
          label: handle.label,
        })}
      </PopoverTitle>
      <DescriptionList
        labelWidth={96}
        className="items-center gap-x-2 gap-y-1.5"
        items={[
          ...(handle.modelKey
            ? [
                handleRow(
                  t('settings.dataAccessDataAccessPanel.modelKey'),
                  handle.modelKey,
                  t('settings.dataAccessDataAccessPanel.copyModelKey'),
                ),
              ]
            : []),
          ...(handle.recordRef
            ? [
                handleRow(
                  t('settings.dataAccessDataAccessPanel.record'),
                  handle.recordRef,
                  t('settings.dataAccessDataAccessPanel.copyRecordReference'),
                ),
              ]
            : []),
          handleRow(
            t('settings.dataAccessDataAccessPanel.apiRoute'),
            route,
            t('settings.dataAccessDataAccessPanel.copyApiRoute'),
          ),
          handleRow(
            t('settings.dataAccessDataAccessPanel.postgres'),
            handle.relation,
            t('settings.dataAccessDataAccessPanel.copyPostgresName'),
          ),
        ]}
      />
      <Tabs
        mode="state"
        label={t('settings.dataAccessDataAccessPanel.snippetLanguage')}
        variant="segment"
        value={tab}
        onValueChange={setTab}
        items={snippets.map((snippet) => ({
          key: snippet.id,
          label: snippet.label,
        }))}
      />
      <CodeBlock
        code={active.code}
        language={active.language}
        label={t('settings.dataAccessDataAccessPanel.snippet', {
          label: active.label,
        })}
        maxHeight="lg"
      />
      <p className="m-0 text-label text-fg-muted">
        {t('settings.dataAccessDataAccessPanel.getTokenRead')}{' '}
        <Link to="/settings/account/api" className="text-link hover:underline">
          {t('settings.dataAccessDataAccessPanel.settingsApi')}
        </Link>
        .
      </p>
    </div>
  )
}

export function DataAccessButton({ handle }: { handle: DataAccessHandle }) {
  return (
    <Popover>
      <PopoverTrigger
        data-data-access-trigger
        className="mx-act"
        aria-label={t('settings.dataAccessDataAccessPanel.dataAccessAria')}
        title={t('settings.dataAccessDataAccessPanel.dataAccessAria')}
      >
        <Icon name="database" size={14} />
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[80vh] overflow-auto">
        <DataAccessPanel handle={handle} />
      </PopoverContent>
    </Popover>
  )
}

export function PaneDataAccess({ href }: { href: string }) {
  const names = useReportingNames()
  const handle = resolveDataAccessHandle(href, names)

  return handle ? <DataAccessButton handle={handle} /> : null
}
