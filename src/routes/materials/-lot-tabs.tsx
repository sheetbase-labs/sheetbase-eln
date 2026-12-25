import { Link } from '@tanstack/react-router'

import { RecordResults } from '#/components/record/record-results'
import { RecordHistoryTab } from '#/components/record-page/record-side-panel'

import { DescriptionList, Section } from '#/components/ui/layout'
import { Button } from '#/components/ui/button'
import { ObjectLink } from '#/components/ui/object-link'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { MaterialSafetySection } from '#/components/materials/material-safety'
import { MOVEMENT_LABELS } from '#/lib/reagent-data'
import type {
  CertificateFile,
  ReagentMovement,
  ReagentUsageLink,
} from '#/lib/reagent-data'
import type { MadeFromIngredient, PreparedWithLot } from '#/lib/solution-prep'
import type { MaterialListRow } from '#/components/materials/materials-data'
import { t } from '#/copy'

import {
  amount,
  dateTimeLabel,
  dayLabel,
  movementChange,
} from './-lot-page-model'
import type { LotTab } from './-lot-page-model'
import { SectionHeading } from '#/components/ui/section-heading'

const madeFromColumns: RegistryColumn<MadeFromIngredient>[] = [
  {
    id: 'material',
    header: t('library.materials.solution.materialColumn'),
    accessorFn: (item) => item.title,
    cell: ({ row }) => (
      <>
        {row.original.recordId ? (
          <Link
            to="/materials/$lotId"
            params={{ lotId: row.original.recordId }}
            className="hover:underline"
          >
            {row.original.title}
          </Link>
        ) : (
          row.original.title
        )}
        <span className="mono ml-2 text-fg-muted">
          {row.original.identifier}
        </span>
      </>
    ),
  },
  {
    id: 'lot',
    header: t('library.materials.solution.lotColumn'),
    accessorFn: (item) => item.lot ?? '',
    cell: ({ row }) => row.original.lot ?? '—',
  },
  {
    id: 'amount',
    header: t('library.materials.solution.amountColumn'),
    accessorFn: (item) => item.quantity,
    cell: ({ row }) => (
      <span className="mono">
        {amount(row.original.quantity, row.original.unit)}
      </span>
    ),
    ...rightAligned<MadeFromIngredient>(),
  },
  {
    id: 'expiry',
    header: t('library.materials.solution.expiryColumn'),
    accessorFn: (item) => item.expiry ?? '',
    cell: ({ row }) => dayLabel(row.original.expiry),
  },
]

const preparedWithColumns: RegistryColumn<PreparedWithLot>[] = [
  {
    id: 'solution',
    header: t('library.materials.solution.solutionColumn'),
    accessorFn: (item) => item.title,
    cell: ({ row }) => (
      <>
        <Link
          to="/materials/$lotId"
          params={{ lotId: row.original.productId }}
          className="hover:underline"
        >
          {row.original.title}
        </Link>
        <span className="mono ml-2 text-fg-muted">
          {row.original.identifier}
        </span>
      </>
    ),
  },
  {
    id: 'amount',
    header: t('library.materials.solution.amountColumn'),
    accessorFn: (item) => item.quantity,
    cell: ({ row }) => (
      <span className="mono">
        {amount(row.original.quantity, row.original.unit)}
      </span>
    ),
    ...rightAligned<PreparedWithLot>(),
  },
  {
    id: 'when',
    header: t('library.materials.solution.whenColumn'),
    accessorFn: (item) => item.createdAt,
    cell: ({ row }) => dayLabel(row.original.createdAt),
  },
]

export function LotCertificateLabel({
  certificate,
  fallback,
}: {
  certificate: CertificateFile | null | undefined
  fallback: string | null
}) {
  if (!certificate) return <>{fallback ?? '—'}</>

  return (
    <Link
      to="/records/$recordId"
      params={{ recordId: certificate.fileRecordId }}
      className="hover:underline"
    >
      {certificate.displayName}
    </Link>
  )
}

export function LotDetailsTab({
  lotId,
  row,
  title,
  projectId,
  canEdit,
  madeFrom,
  certificate,
  certificateNote,
  ledger,
  usage,
  userLabel,
  onTab,
}: {
  lotId: string
  row: MaterialListRow
  title: string
  projectId: string | null
  canEdit: boolean
  madeFrom: readonly MadeFromIngredient[] | null | undefined
  certificate: CertificateFile | null | undefined
  certificateNote: string | null
  ledger: readonly ReagentMovement[] | undefined
  usage: readonly ReagentUsageLink[] | undefined
  userLabel: (userId: string) => string
  onTab: (tab: LotTab) => void
}) {
  return (
    <>
      <section
        aria-label={t('library.materials.lot.release')}
        className="max-w-xl"
      >
        <SectionHeading className="mb-1.5">
          {t('library.materials.lot.release')}
        </SectionHeading>
        <DescriptionList
          labelWidth={96}
          items={[
            [t('library.materials.lot.releasedBy'), row.releasedBy ?? '—'],
            [t('library.materials.lot.releasedOn'), dayLabel(row.releasedAt)],
          ]}
        />
      </section>
      {madeFrom && madeFrom.length > 0 ? (
        <section aria-label={t('library.materials.solution.madeFrom')}>
          <SectionHeading className="mb-1.5">
            {t('library.materials.solution.madeFrom')}
          </SectionHeading>
          <TableBox className="shrink-0">
            <RegistryGrid
              label={t('library.materials.solution.madeFrom')}
              rows={[...madeFrom]}
              columns={madeFromColumns}
              getRowId={(item) => item.id}
              selectable={false}
            />
          </TableBox>
        </section>
      ) : null}
      <section
        aria-label={t('library.materials.lot.certificate')}
        className="max-w-xl"
      >
        <SectionHeading className="mb-1.5">
          {t('library.materials.lot.certificateOfAnalysis')}
        </SectionHeading>
        {certificate ? (
          <span className="text-label">
            <LotCertificateLabel certificate={certificate} fallback={null} />
          </span>
        ) : (
          <p className="text-label text-fg-muted">
            {certificateNote ??
              t('library.materials.lot.noCertificateIsAttachedTo')}
          </p>
        )}
      </section>
      <LotRecentSections
        ledger={ledger}
        usage={usage}
        userLabel={userLabel}
        onTab={onTab}
      />
      <MaterialSafetySection
        recordId={lotId}
        name={title}
        projectId={projectId}
        canEdit={canEdit}
      />
    </>
  )
}

const OVERVIEW_ROWS = 5

/** The lot's movements, one row each; the overview shows a few, the Ledger tab all of them. */
/** `compact` is the short list on Details: no reason, and no name on a phone. */
function LedgerTable({
  movements,
  userLabel,
  compact = false,
}: {
  movements: readonly ReagentMovement[]
  userLabel: (userId: string) => string
  compact?: boolean
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('library.materials.lot.when')}</TableHead>
          <TableHead>{t('library.materials.lot.movement')}</TableHead>
          <TableHead align="right">
            {t('library.materials.lot.change')}
          </TableHead>
          <TableHead align="right">
            {t('library.materials.lot.balance')}
          </TableHead>
          <TableHead className={compact ? 'max-md:hidden' : undefined}>
            {t('library.materials.lot.by')}
          </TableHead>
          {compact ? null : (
            <TableHead>{t('library.materials.lot.reason')}</TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {movements.map((m) => (
          <TableRow key={m.id}>
            <TableCell>
              {compact ? dayLabel(m.createdAt) : dateTimeLabel(m.createdAt)}
            </TableCell>
            <TableCell>{MOVEMENT_LABELS[m.operation]}</TableCell>
            <TableCell align="right" className="mono">
              {movementChange(m)}
            </TableCell>
            <TableCell align="right" className="mono">
              {amount(m.resultingQuantity, m.unit)}
            </TableCell>
            <TableCell className={compact ? 'max-md:hidden' : undefined}>
              {m.actorUserId ? userLabel(m.actorUserId) : '—'}
            </TableCell>
            {compact ? null : <TableCell>{m.reason ?? '—'}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Where the lot was used: the record, when, and how much. */
function UsageTable({ links }: { links: readonly ReagentUsageLink[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('library.materials.lot.usedInRecord')}</TableHead>
          <TableHead>{t('library.materials.lot.when')}</TableHead>
          <TableHead align="right">
            {t('library.materials.lot.quantity2')}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {links.map((link) => (
          <TableRow key={link.id}>
            <TableCell>
              <ObjectLink
                kind="experiment"
                id={link.sourceRecordId ?? undefined}
                identifier={link.sourceIdentifier}
              />
            </TableCell>
            <TableCell>
              {link.createdAt ? dayLabel(link.createdAt) : '—'}
            </TableCell>
            <TableCell align="right" className="mono">
              {link.quantity != null ? amount(link.quantity, link.unit) : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** A few rows of what happened to the lot and where it went; the tabs have all of it. */
function LotRecentSections({
  ledger,
  usage,
  userLabel,
  onTab,
}: {
  ledger: readonly ReagentMovement[] | undefined
  usage: readonly ReagentUsageLink[] | undefined
  userLabel: (userId: string) => string
  onTab: (tab: LotTab) => void
}) {
  return (
    <>
      {ledger?.length ? (
        <Section
          title={t('library.materials.lot.recentMovements')}
          count={ledger.length}
          action={
            <Button variant="quiet" size="sm" onClick={() => onTab('ledger')}>
              {t('library.materials.lot.ledger')}
            </Button>
          }
        >
          <TableBox>
            <LedgerTable
              movements={ledger.slice(0, OVERVIEW_ROWS)}
              userLabel={userLabel}
              compact
            />
          </TableBox>
        </Section>
      ) : null}
      {usage?.length ? (
        <Section
          title={t('library.materials.lot.usedIn')}
          count={usage.length}
          action={
            <Button variant="quiet" size="sm" onClick={() => onTab('used')}>
              {t('library.materials.lot.usedIn')}
            </Button>
          }
        >
          <TableBox>
            <UsageTable links={usage.slice(0, OVERVIEW_ROWS)} />
          </TableBox>
        </Section>
      ) : null}
    </>
  )
}

export function LotLedgerTab({
  ledger,
  isLoading,
  userLabel,
}: {
  ledger: readonly ReagentMovement[] | undefined
  isLoading: boolean
  userLabel: (userId: string) => string
}) {
  return (
    <section aria-label={t('library.materials.lot.ledger')}>
      {ledger && ledger.length > 0 ? (
        <TableBox>
          <LedgerTable movements={ledger} userLabel={userLabel} />
        </TableBox>
      ) : (
        <p className="text-label text-fg-muted">
          {isLoading
            ? t('library.materials.lot.loadingLedger')
            : t('library.materials.lot.noMovementsYet')}
        </p>
      )}
    </section>
  )
}

export function LotUsedTab({
  preparedWith,
  usage,
  usageLoading,
}: {
  preparedWith: readonly PreparedWithLot[] | null | undefined
  usage: readonly ReagentUsageLink[] | undefined
  usageLoading: boolean
}) {
  return (
    <>
      {preparedWith && preparedWith.length > 0 ? (
        <section aria-label={t('library.materials.solution.preparedWith')}>
          <SectionHeading className="mb-1.5">
            {t('library.materials.solution.preparedWith')}
          </SectionHeading>
          <TableBox className="shrink-0">
            <RegistryGrid
              label={t('library.materials.solution.preparedWith')}
              rows={[...preparedWith]}
              columns={preparedWithColumns}
              getRowId={(item) => item.id}
              selectable={false}
            />
          </TableBox>
        </section>
      ) : null}
      <section aria-label={t('library.materials.lot.usedIn')}>
        {usage?.length ? (
          <TableBox>
            <UsageTable links={usage} />
          </TableBox>
        ) : (
          <p className="text-label text-fg-muted">
            {usageLoading
              ? t('common.states.loading')
              : t('library.materials.lot.noExperimentHasUsedThis')}
          </p>
        )}
      </section>
    </>
  )
}

export function LotTabPanel({
  tab,
  lotId,
  recordId,
  row,
  title,
  projectId,
  canEdit,
  madeFrom,
  certificate,
  ledger,
  userLabel,
  preparedWith,
  usage,
  onTab,
}: {
  tab: LotTab
  lotId: string
  recordId: string
  row: MaterialListRow
  title: string
  projectId: string | null
  canEdit: boolean
  madeFrom: readonly MadeFromIngredient[] | null | undefined
  certificate: CertificateFile | null | undefined
  ledger: { data: readonly ReagentMovement[] | undefined; isLoading: boolean }
  userLabel: (userId: string) => string
  preparedWith: readonly PreparedWithLot[] | null | undefined
  usage: { data: readonly ReagentUsageLink[] | undefined; isLoading: boolean }
  onTab: (tab: LotTab) => void
}) {
  switch (tab) {
    case 'details':
      return (
        <LotDetailsTab
          lotId={lotId}
          row={row}
          title={title}
          projectId={projectId}
          canEdit={canEdit}
          madeFrom={madeFrom}
          certificate={certificate}
          certificateNote={row.certificate}
          ledger={ledger.data}
          usage={usage.data}
          userLabel={userLabel}
          onTab={onTab}
        />
      )
    case 'ledger':
      return (
        <LotLedgerTab
          ledger={ledger.data}
          isLoading={ledger.isLoading}
          userLabel={userLabel}
        />
      )
    case 'used':
      return (
        <LotUsedTab
          preparedWith={preparedWith}
          usage={usage.data}
          usageLoading={usage.isLoading}
        />
      )
    case 'results':
      return <RecordResults recordId={recordId} />
    case 'history':
      return <RecordHistoryTab recordId={recordId} />
  }
}
