import { cn } from '#/lib/utils'
import { useState } from 'react'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ProtocolDocument } from '#/components/protocols/protocol-document'
import { ProtocolHazards } from '#/components/protocols/protocol-hazards'
import { ProtocolVersionSections } from '#/components/protocols/protocol-inspector'
import {
  ProtocolVersionsPanel,
  protocolVersionsKey,
} from '#/components/protocols/protocol-versions-panel'
import { ProtocolTrainingRoster } from '#/components/protocols/protocol-training-roster'
import { ProtocolVersionTraining } from '#/components/protocols/protocol-version-training'
import { ObjectLink, objectLinkClass } from '#/components/ui/object-link'
import type { TabsProps } from '#/components/ui/tabs'
import {
  DropdownMenuItem,
  DropdownMenuLinkItem,
} from '#/components/ui/dropdown-menu'
import { PageAliases } from '#/components/record-page/record-aliases'
import { RecordPage } from '#/components/record-page/record-page'
import type {
  RecordFact,
  RecordPageProps,
} from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import {
  RecordActivity,
  RecordHistoryTab,
  RecordLinks,
} from '#/components/record-page/record-side-panel'
import { PageHeader, Muted, Section } from '#/components/ui/layout'
import { EmptyState } from '#/components/ui/empty-state'
import { ShortOnPhone } from '#/components/ui/short-on-phone'
import { Button } from '#/components/ui/button'
import { useRecentViewTracking } from '#/lib/recents'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  fetchBlocksForRecord,
  fetchRecord,
  fetchLinksForRecord,
  fetchRevision,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'

import {
  acknowledgeProtocolVersion,
  fetchProtocolAcknowledgements,
  fetchProtocolAcknowledgeWriter,
  fetchProtocolVersions,
} from '#/lib/controlled-protocols'
import { useUserNames } from '#/lib/user-names'
import { protocolStatus } from '#/components/protocols/protocols-registry-grid'
import type { ProtocolStatus } from '#/components/protocols/protocol-status'
import type { ProtocolVersion } from '#/lib/controlled-protocols'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { statusWord } from '#/lib/status-words'
import { Field } from '#/components/ui/input'

const tabs = [
  'document',
  'template',
  'usedby',
  'versions',
  'training',
  'history',
] as const

type ProtocolTab = (typeof tabs)[number]

const protocolSearchSchema = z.object({
  section: z.enum(tabs).optional().catch(undefined),
})

type ProtocolSearch = z.infer<typeof protocolSearchSchema>

export const Route = createFileRoute('/protocols/$protocolId')({
  validateSearch: (search): ProtocolSearch =>
    protocolSearchSchema.parse(search),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ProtocolPage,
})

type ProtocolBlock = NonNullable<
  Awaited<ReturnType<typeof fetchBlocksForRecord>>
>[number]

type ProtocolLink = NonNullable<
  Awaited<ReturnType<typeof fetchLinksForRecord>>
>[number]

type ProtocolRecord = NonNullable<Awaited<ReturnType<typeof fetchRecord>>>

type ProtocolSnapshotBlock = NonNullable<
  Awaited<ReturnType<typeof fetchRevision>>
>['block_snapshot'][number]

function protocolTabs(
  tab: ProtocolTab,
  counts: { blocks: number; links: number; versions: number },
): TabsProps {
  const items: [ProtocolTab, string, number | undefined][] = [
    ['document', t('library.protocols.detail.document'), undefined],
    ['template', t('library.protocols.detail.template'), counts.blocks],
    ['usedby', t('library.protocols.detail.usedBy'), counts.links],
    ['versions', t('library.protocols.detail.versions'), counts.versions],
    ['training', t('library.protocols.detail.training'), undefined],
    ['history', t('notebook.recordPage.history'), undefined],
  ]

  return {
    mode: 'url',
    label: t('library.protocols.detail.protocolSections'),
    value: tab,
    items: items.map(([key, label, count]) => ({
      key,
      label,
      count,
      end: key === 'history',
      link: {
        search: { section: key === 'document' ? undefined : key },
      },
    })),
  }
}

function protocolFacts(
  protocol: ProtocolRecord,
  effectiveVersion: ProtocolVersion | undefined,
  ownerLabel: string,
): RecordFact[] {
  return [
    ...(effectiveVersion?.effective_at
      ? [
          {
            label: t('library.protocols.detail.since'),
            value: formatDate(effectiveVersion.effective_at),
          },
        ]
      : []),
    ...(effectiveVersion?.review_due_at
      ? [
          {
            label: t('library.protocols.detail.reviewDueFact'),
            value: formatDate(effectiveVersion.review_due_at),
          },
        ]
      : []),
    { label: t('library.protocols.detail.ownerFact'), value: ownerLabel },
    {
      label: t('library.protocols.detail.updatedFact'),
      value: formatDate(protocol.updatedAt),
    },
  ]
}

function ProtocolStateLine({
  protocolId,
  versions,
  effectiveVersion,
}: {
  protocolId: string
  versions: ProtocolVersion[]
  effectiveVersion: ProtocolVersion | undefined
}): React.ReactElement | null {
  const inReview = versions.find((v) => v.status === 'in_review')

  const versionsLink = (
    <Link
      to="/protocols/$protocolId"
      params={{ protocolId }}
      search={{ section: 'versions' }}
      className={cn(objectLinkClass)}
    >
      {t('library.protocols.detail.openVersions')}
    </Link>
  )

  if (
    effectiveVersion?.review_due_at &&
    Date.parse(effectiveVersion.review_due_at) < Date.now()
  ) {
    return (
      <RecordStateLine tone="warn" action={versionsLink}>
        {t('library.protocols.detail.reviewOverdue', {
          version: effectiveVersion.version,
          reviewDueAt: formatDate(effectiveVersion.review_due_at),
        })}
      </RecordStateLine>
    )
  }

  if (inReview) {
    return (
      <RecordStateLine tone="review" action={versionsLink}>
        {t('library.protocols.detail.versionInReview', {
          version: inReview.version,
        })}
      </RecordStateLine>
    )
  }

  if (!effectiveVersion) {
    return (
      <RecordStateLine tone="info" action={versionsLink}>
        {t('library.protocols.detail.noEffectiveLine')}
      </RecordStateLine>
    )
  }

  return null
}

function ProtocolActions({
  protocol,
  effectiveVersion,
}: {
  protocol: ProtocolRecord
  effectiveVersion: ProtocolVersion | undefined
}): React.ReactElement {
  return (
    <>
      {effectiveVersion ? (
        <Button
          variant="primary"
          aria-label={t('library.protocols.detail.newExperimentFromThis')}
          nativeButton={false}
          render={
            <Link
              to="/experiments/new"
              search={{
                protocol: protocol.id,
                returnTo: `/protocols/${encodeURIComponent(protocol.id)}`,
              }}
            />
          }
        >
          <ShortOnPhone
            short={t('library.protocols.detail.newExperimentFromThisShort')}
            full={t('library.protocols.detail.newExperimentFromThis')}
          />
        </Button>
      ) : (
        <Button
          variant="primary"
          aria-label={t('library.protocols.detail.openWorkingDocument')}
          nativeButton={false}
          render={
            <Link
              to="/records/$recordId/notebook"
              params={{ recordId: protocol.id }}
            />
          }
        >
          <ShortOnPhone
            short={t('library.protocols.detail.openWorkingDocumentShort')}
            full={t('library.protocols.detail.openWorkingDocument')}
          />
        </Button>
      )}
    </>
  )
}

function ProtocolMoreItems({
  protocol,
  effectiveVersion,
}: {
  protocol: ProtocolRecord
  effectiveVersion: ProtocolVersion | undefined
}): React.ReactElement {
  return (
    <>
      {effectiveVersion ? (
        <DropdownMenuLinkItem
          icon="edit"
          render={
            <Link
              to="/records/$recordId/notebook"
              params={{ recordId: protocol.id }}
            />
          }
        >
          {t('library.protocols.detail.openWorkingDocument')}
        </DropdownMenuLinkItem>
      ) : null}
      <DropdownMenuItem icon="download" onClick={() => window.print()}>
        {t('library.protocols.detail.exportPdf')}
      </DropdownMenuItem>
      <DropdownMenuLinkItem
        icon="user"
        render={
          <Link
            to="/protocols/$protocolId"
            params={{ protocolId: protocol.id }}
            search={{ section: 'training' }}
          />
        }
      >
        {t('library.protocols.detail.assignTraining')}
      </DropdownMenuLinkItem>
    </>
  )
}

function ProtocolDocumentTab({
  hazards,
  blocks,
  blocksPending,
  blocksError,
  versionRows,
  shownVersion,
  snapshotBlocks,
  snapshotPending,
  onPickVersion,
}: {
  hazards: ProtocolLink[]
  blocks: ProtocolBlock[] | undefined
  blocksPending: boolean
  blocksError: boolean
  versionRows: ProtocolVersion[]
  shownVersion: ProtocolVersion | undefined
  snapshotBlocks: ProtocolSnapshotBlock[] | null
  snapshotPending: boolean
  onPickVersion: (versionId: string) => void
}): React.ReactElement {
  return (
    <div className="flex min-h-full">
      <div className="mx-auto flex w-full min-w-0 max-w-[760px] flex-1 flex-col gap-4 px-4 py-4 md:px-6">
        <ProtocolHazards links={hazards} />
        {versionRows.length > 1 ? (
          <Field
            label={t('library.protocols.detail.version')}
            className="flex-row items-center gap-2"
          >
            <Select
              aria-label={t('library.protocols.detail.protocolVersion')}
              value={shownVersion?.id ?? ''}
              onChange={(e) => onPickVersion(e.target.value)}
            >
              {versionRows.map((v) => (
                <option key={v.id} value={v.id}>
                  {t('library.protocols.detail.version2', {
                    version: v.version,
                    status: statusWord(v.status).toLowerCase(),
                  })}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <ProtocolVersionedDocument
          version={shownVersion}
          snapshotBlocks={snapshotBlocks}
          snapshotPending={snapshotPending}
          blocks={blocks}
          blocksPending={blocksPending}
          blocksError={blocksError}
        />
      </div>
    </div>
  )
}

function ProtocolVersionedDocument({
  version,
  snapshotBlocks,
  snapshotPending,
  blocks,
  blocksPending,
  blocksError,
}: {
  version: ProtocolVersion | undefined
  snapshotBlocks: ProtocolSnapshotBlock[] | null
  snapshotPending: boolean
  blocks: ProtocolBlock[] | undefined
  blocksPending: boolean
  blocksError: boolean
}): React.ReactElement {
  if (version && snapshotBlocks)
    return (
      <ProtocolDocument
        blocks={[...snapshotBlocks].sort((a, b) => a.order - b.order)}
      />
    )

  if (blocksPending || (version && snapshotPending))
    return (
      <p role="status">
        {t('library.protocols.detail.loadingProtocolDocument')}
      </p>
    )

  if (blocksError)
    return (
      <p role="alert">
        {t('library.protocols.detail.theProtocolDocumentCouldNot')}
      </p>
    )

  return (
    <Section title={t('library.protocols.detail.workingDocument')}>
      <ProtocolDocument blocks={blocks ?? []} />
    </Section>
  )
}

function ProtocolTemplateTab({
  blocks,
}: {
  blocks: ProtocolBlock[] | undefined
}): React.ReactElement {
  const columns: RegistryColumn<ProtocolBlock>[] = [
    {
      id: 'order',
      header: t('library.protocols.detail.order'),
      cell: ({ row }) => row.original.order,
      meta: {
        ...rightAligned<ProtocolBlock>().meta,
        cellClassName: 'num text-right',
      },
    },
    {
      id: 'block',
      header: t('library.protocols.detail.block'),
      cell: ({ row }) => row.original.type,
    },
    {
      id: 'edits',
      header: t('library.protocols.detail.edits'),
      cell: ({ row }) => row.original.version,
      meta: { cellClassName: 'text-fg-muted' },
    },
  ]

  return (
    <div className="px-4 py-4 md:px-6">
      <Section
        title={t('library.protocols.detail.template')}
        count={blocks?.length ?? 0}
      >
        {blocks?.length ? (
          <TableBox>
            <RegistryGrid
              label={t('library.protocols.detail.protocolTemplateBlocks')}
              rows={blocks}
              columns={columns}
              getRowId={(b) => b.id}
              selectable={false}
            />
          </TableBox>
        ) : (
          <Muted>
            {t('library.protocols.detail.thisProtocolHasNoNotebook')}
          </Muted>
        )}
      </Section>
    </div>
  )
}

function ProtocolUsedByTab({
  links,
}: {
  links: ProtocolLink[] | undefined
}): React.ReactElement {
  const columns: RegistryColumn<ProtocolLink>[] = [
    {
      id: 'record',
      header: t('library.protocols.detail.record'),
      cell: ({ row }) => (
        <ObjectLink
          kind={row.original.targetKind}
          id={row.original.targetRecordId}
          identifier={row.original.targetIdentifier}
        />
      ),
    },
    {
      id: 'kind',
      header: t('library.protocols.detail.kind'),
      cell: ({ row }) => row.original.targetKind,
    },
    {
      id: 'link',
      header: t('library.protocols.detail.link'),
      cell: ({ row }) => row.original.linkType,
      meta: { cellClassName: 'text-fg-muted' },
    },
  ]

  return (
    <div className="px-4 py-4 md:px-6">
      <Section
        title={t('library.protocols.detail.usedBy')}
        count={links?.length ?? 0}
      >
        {links?.length ? (
          <TableBox>
            <RegistryGrid
              label={t('library.protocols.detail.recordsLinkedToThisProtocol')}
              rows={links}
              columns={columns}
              getRowId={(l) => l.id}
              selectable={false}
            />
          </TableBox>
        ) : (
          <Muted>{t('library.protocols.detail.noRecordsLinkToThis')}</Muted>
        )}
      </Section>
    </div>
  )
}

function ProtocolTabBody({
  tab,
  protocolId,
  context,
  links,
  blocks,
  blocksPending,
  blocksError,
  versionRows,
  shownVersion,
  snapshotBlocks,
  snapshotPending,
  onPickVersion,
}: {
  tab: ProtocolTab
  protocolId: string
  context: ReturnType<typeof Route.useRouteContext>['context']
  links: ProtocolLink[] | undefined
  blocks: ProtocolBlock[] | undefined
  blocksPending: boolean
  blocksError: boolean
  versionRows: ProtocolVersion[]
  shownVersion: ProtocolVersion | undefined
  snapshotBlocks: ProtocolSnapshotBlock[] | null
  snapshotPending: boolean
  onPickVersion: (versionId: string) => void
}): React.ReactElement {
  if (tab === 'document')
    return (
      <ProtocolDocumentTab
        hazards={links ?? []}
        blocks={blocks}
        blocksPending={blocksPending}
        blocksError={blocksError}
        versionRows={versionRows}
        shownVersion={shownVersion}
        snapshotBlocks={snapshotBlocks}
        snapshotPending={snapshotPending}
        onPickVersion={onPickVersion}
      />
    )

  if (tab === 'training')
    return (
      <div className="px-4 py-4 md:px-6">
        <TrainingTab protocolId={protocolId} />
      </div>
    )

  if (tab === 'template') return <ProtocolTemplateTab blocks={blocks} />

  if (tab === 'usedby') return <ProtocolUsedByTab links={links} />

  if (tab === 'history')
    return (
      <div className="px-4 py-5 md:px-6">
        <RecordHistoryTab recordId={protocolId} />
      </div>
    )

  return (
    <div className="px-4 py-4 md:px-6">
      <ProtocolVersionsPanel
        protocolRecordId={protocolId}
        workspaceId={context.workspace?.id}
        role={context.workspace?.role}
        user={{ id: context.user.id, name: context.user.name }}
      />
    </div>
  )
}

function protocolRecordStatus(
  protocol: ProtocolRecord,
  versions: ProtocolVersion[],
  effectiveVersion: ProtocolVersion | undefined,
): ProtocolStatus {
  if (protocol.status !== 'active' || effectiveVersion) {
    return protocolStatus(protocol.status)
  }

  if (versions.length === 0) return protocolStatus(protocol.status)

  return versions.some((v) => v.status === 'in_review')
    ? protocolStatus('under_review')
    : protocolStatus('draft')
}

function shownProtocolVersion(
  versions: ProtocolVersion[],
  pickedId: string | null,
): ProtocolVersion | undefined {
  return (
    versions.find((v) => v.id === pickedId) ??
    versions.find((v) => v.status === 'effective') ??
    [...versions].sort((a, b) => b.version - a.version).at(0)
  )
}

function protocolHeaderStatus(
  status: ProtocolStatus,
  effectiveVersion: ProtocolVersion | undefined,
): NonNullable<RecordPageProps['status']> {
  return {
    tone: status.tone,
    label: effectiveVersion
      ? t('library.protocols.detail.effectiveV', {
          version: effectiveVersion.version,
        })
      : status.label,
  }
}

function ProtocolUnavailable({
  loading,
}: {
  loading: boolean
}): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('library.protocols.detail.protocols'),
            link: { to: '/protocols' },
          },
        ]}
        title={
          loading
            ? t('library.protocols.detail.loadingProtocol')
            : t('library.protocols.detail.protocolNotFound')
        }
      />
      {loading ? null : (
        <div className="px-4 py-4 md:px-6">
          <EmptyState
            icon="protocol"
            title={t('library.protocols.detail.thisProtocolIsntAvailableTo')}
            description={t('library.protocols.detail.itMayHaveBeenRemoved')}
            action={
              <Button nativeButton={false} render={<Link to="/protocols" />}>
                {t('library.protocols.detail.backToProtocols')}
              </Button>
            }
          />
        </div>
      )}
    </div>
  )
}

function ProtocolPage() {
  const { protocolId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const tab = search.section ?? 'document'

  const record = useQuery({
    queryKey: notebookQueryKeys.record(protocolId),
    queryFn: () => fetchRecord(notebookDataClient, protocolId),
  })

  const blocks = useQuery({
    queryKey: ['ui-port', 'protocol-blocks', protocolId],
    queryFn: () => fetchBlocksForRecord(notebookDataClient, protocolId),
  })

  const links = useQuery({
    queryKey: ['ui-port', 'protocol-links', protocolId],
    queryFn: () => fetchLinksForRecord(notebookDataClient, protocolId),
  })

  const versions = useQuery({
    queryKey: protocolVersionsKey(protocolId),
    queryFn: () => fetchProtocolVersions(notebookDataClient, protocolId),
  })

  const [pickedVersionId, setPickedVersionId] = useState<string | null>(null)
  const versionRows = versions.data ?? []

  const shownVersion = shownProtocolVersion(versionRows, pickedVersionId)

  const snapshot = useQuery({
    queryKey: ['ui-port', 'protocol-revision', shownVersion?.id ?? ''],
    queryFn: () => fetchRevision(notebookDataClient, shownVersion?.id ?? ''),
    enabled: Boolean(shownVersion),
  })

  const names = useUserNames(record.data ? [record.data.createdByUserId] : [])

  const p = record.data
  useRecentViewTracking('record', p?.kind === 'protocol_template' ? p.id : null)

  if (!p || p.kind !== 'protocol_template')
    return <ProtocolUnavailable loading={record.isLoading} />

  const effectiveVersion = versionRows.find((v) => v.status === 'effective')

  const status = protocolRecordStatus(p, versionRows, effectiveVersion)

  return (
    <RecordPage
      recordId={p.id}
      aliasRecordId={p.id}
      trail={[
        {
          label: t('library.protocols.detail.protocols'),
          link: { to: '/protocols' },
        },
        { label: p.identifier, mono: true },
      ]}
      title={p.title}
      identifier={p.identifier}
      status={protocolHeaderStatus(status, effectiveVersion)}
      facts={protocolFacts(
        p,
        effectiveVersion,
        names.userLabel(p.createdByUserId),
      )}
      actions={
        <ProtocolActions protocol={p} effectiveVersion={effectiveVersion} />
      }
      favourite={{ kind: 'record', objectId: p.id }}
      more={
        <ProtocolMoreItems protocol={p} effectiveVersion={effectiveVersion} />
      }
      stateLine={
        <ProtocolStateLine
          protocolId={protocolId}
          versions={versionRows}
          effectiveVersion={effectiveVersion}
        />
      }
      tabs={protocolTabs(tab, {
        blocks: blocks.data?.length ?? 0,
        links: links.data?.length ?? 0,
        versions: versionRows.length,
      })}
      sideLabel={t('library.protocols.protocolInspector.protocolVersion')}
      side={
        <>
          <ProtocolVersionSections
            protocolId={protocolId}
            version={shownVersion}
            versions={versionRows}
          />
          <PageAliases />
          <RecordLinks id={p.id} />
          <RecordActivity
            recordId={p.id}
            historyLink={{
              to: '/protocols/$protocolId',
              params: { protocolId },
              search: { section: 'history' },
            }}
          />
        </>
      }
      flush
    >
      <div className="max-md:pb-20">
        <ProtocolTabBody
          tab={tab}
          protocolId={protocolId}
          context={context}
          links={links.data}
          blocks={blocks.data}
          blocksPending={blocks.isPending}
          blocksError={blocks.isError}
          versionRows={versionRows}
          shownVersion={shownVersion}
          snapshotBlocks={snapshot.data?.block_snapshot ?? null}
          snapshotPending={snapshot.isPending}
          onPickVersion={setPickedVersionId}
        />
      </div>
    </RecordPage>
  )
}

function TrainingTab({ protocolId }: { protocolId: string }) {
  const { context } = Route.useRouteContext()
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const versions = useQuery({
    queryKey: ['ui-port', 'protocol-versions', protocolId],
    queryFn: () => fetchProtocolVersions(notebookDataClient, protocolId),
  })

  const rows = versions.data ?? []

  const version =
    rows.find((v) => v.id === selectedId) ??
    rows.find((v) => v.status === 'effective') ??
    rows.at(0)

  const acknowledgements = useQuery({
    queryKey: ['ui-port', 'protocol-acknowledgements', version?.id ?? ''],
    queryFn: () =>
      fetchProtocolAcknowledgements(notebookDataClient, version?.id ?? ''),
    enabled: Boolean(version),
  })

  const writer = useQuery({
    queryKey: [
      'ui-port',
      'protocol-acknowledge-writer',
      version?.workspace_id ?? '',
    ],
    queryFn: () =>
      fetchProtocolAcknowledgeWriter(
        notebookDataClient,
        version?.workspace_id ?? '',
      ),
    enabled: Boolean(version),
  })

  const members = useQuery({
    queryKey: ['ui-port', 'protocol-training-members'],
    queryFn: () =>
      notebookDataClient.rpc<{ user_id: string; name: string }[]>(
        'workspace_members_list',
        {},
      ),
    staleTime: 60_000,
  })

  const acknowledge = useMutation({
    mutationFn: (versionId: string) =>
      acknowledgeProtocolVersion(notebookDataClient, versionId),
    onSuccess: () => {
      toast(t('library.protocols.detail.versionAcknowledged'))
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'protocol-acknowledgements'],
      })
    },
  })

  if (versions.isPending) {
    return (
      <p role="status">
        {t('library.protocols.detail.loadingProtocolVersions')}
      </p>
    )
  }

  if (versions.isError) {
    return (
      <p role="alert">
        {t('library.protocols.detail.theProtocolVersionsCouldNot')}
      </p>
    )
  }

  if (!version) {
    return (
      <EmptyState
        icon="protocol"
        title={t('library.protocols.detail.noFrozenVersionsYet')}
        description={t('library.protocols.detail.aVersionIsFrozenWhen')}
      />
    )
  }

  if (writer.isPending) {
    return (
      <p role="status">
        {t('library.protocols.detail.loadingProtocolTraining')}
      </p>
    )
  }

  return (
    <ProtocolTrainingPanel
      protocolId={protocolId}
      versions={rows}
      version={version}
      onSelect={setSelectedId}
      members={members.data ?? []}
      acknowledgements={acknowledgements.data ?? []}
      currentUserId={context.user.id}
      writer={writer.data ?? false}
      acknowledging={acknowledge.isPending}
      failure={acknowledge.error}
      onAcknowledge={() => acknowledge.mutate(version.id)}
    />
  )
}

function ProtocolTrainingPanel({
  protocolId,
  versions,
  version,
  onSelect,
  members,
  acknowledgements,
  currentUserId,
  writer,
  acknowledging,
  failure,
  onAcknowledge,
}: {
  protocolId: string
  versions: ProtocolVersion[]
  version: ProtocolVersion
  onSelect: (versionId: string) => void
  members: { user_id: string; name: string }[]
  acknowledgements: Awaited<ReturnType<typeof fetchProtocolAcknowledgements>>
  currentUserId: string
  writer: boolean
  acknowledging: boolean
  failure: unknown
  onAcknowledge: () => void
}): React.ReactElement {
  const pickerView =
    versions.length > 1 ? (
      <Field
        label={t('library.protocols.detail.version')}
        className="flex-row items-center gap-2"
      >
        <Select
          aria-label={t('library.protocols.detail.protocolVersion')}
          value={version.id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              v{v.version} · {statusWord(v.status)}
            </option>
          ))}
        </Select>
      </Field>
    ) : null

  return (
    <div className="flex flex-col gap-4">
      {pickerView}
      <ProtocolTrainingRoster
        protocolId={protocolId}
        members={members}
        writer={writer}
      />
      <ProtocolVersionTraining
        version={version}
        members={members}
        acknowledgements={acknowledgements}
        currentUserId={currentUserId}
        acknowledging={acknowledging}
        error={failure instanceof Error ? failure.message : undefined}
        writer={writer}
        onAcknowledge={onAcknowledge}
      />
    </div>
  )
}
