import { Button } from '#/components/ui/button'
import { LifecycleMenu } from '#/components/models/lifecycle-menu'
import { t } from '#/copy'
import { Status } from '#/components/ui/status'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { versionMode } from '#/lib/pipelines/version-mode'
import { words } from '#/lib/pipelines/simple/words'
import { formatDate } from '#/lib/format-date'
import type { PipelineDefinitionVersionWire } from '#/lib/pipelines/types'
import { toneOf } from '#/lib/status-tone'

const hs = words('history')

const LIFECYCLE = {
  draft: { tone: toneOf('draft'), label: 'draft' },
  published: { tone: toneOf('published'), label: 'published' },
  retired: { tone: toneOf('retired'), label: 'retired' },
} as const

export function HistoryTable({
  versions,
  names,
  convertedVersion,
  onOpen,
  onDuplicate,
  onRetire,
}: {
  versions: PipelineDefinitionVersionWire[]

  names: Record<string, string>

  convertedVersion: Set<string>
  onOpen: (version: PipelineDefinitionVersionWire) => void
  onDuplicate: (version: PipelineDefinitionVersionWire) => void
  onRetire?: (version: PipelineDefinitionVersionWire) => Promise<void>
}) {
  return (
    <TableBox>
      <Table caption={hs('aria')}>
        <TableHeader>
          <TableRow>
            <TableHead>{hs('version')}</TableHead>
            <TableHead>{hs('mode')}</TableHead>
            <TableHead>{hs('state')}</TableHead>
            <TableHead>{hs('made')}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody empty={hs('none')} colSpan={5}>
          {versions.map((version) => {
            const lifecycle = LIFECYCLE[version.lifecycle]

            const who = version.created_by_user_id
              ? names[version.created_by_user_id]
              : undefined

            return (
              <TableRow key={version.id}>
                <TableCell className="font-medium">
                  v{version.version}
                </TableCell>
                <TableCell>{words('mode')(versionMode(version))}</TableCell>
                <TableCell>
                  <Status tone={lifecycle.tone}>{hs(lifecycle.label)}</Status>
                </TableCell>
                <TableCell className="text-fg-muted">
                  {convertedVersion.has(version.id)
                    ? `${hs('convertedBy')} · `
                    : ''}
                  {who ? `${who} · ` : ''}
                  {version.lifecycle === 'published' && version.published_at
                    ? hs('publishedAt', {
                        date: formatDate(version.published_at),
                      })
                    : version.lifecycle === 'retired' && version.retired_at
                      ? hs('retiredAt', {
                          date: formatDate(version.retired_at),
                        })
                      : formatDate(version.created_at)}
                </TableCell>
                <TableCell className="text-right">
                  <span className="inline-flex gap-1.5">
                    <Button
                      size="sm"
                      variant="quiet"
                      onClick={() => onOpen(version)}
                    >
                      {hs('open')}
                    </Button>
                    <Button
                      size="sm"
                      variant="quiet"
                      onClick={() => onDuplicate(version)}
                    >
                      {hs('duplicate')}
                    </Button>
                    {onRetire && version.lifecycle !== 'retired' ? (
                      <LifecycleMenu
                        noun={t('features.pipelineSimple.history.versionNoun')}
                        retired={false}
                        consequence={t(
                          'features.pipelineSimple.history.retireConsequence',
                        )}
                        onRetire={() => onRetire(version)}
                      />
                    ) : null}
                  </span>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableBox>
  )
}
