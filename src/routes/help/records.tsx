import { Link, createFileRoute } from '@tanstack/react-router'

import { buttonVariants } from '#/components/ui/button'
import { t } from '#/copy'
import { PageHeader } from '#/components/ui/layout'
import { DotGlyph } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { cn } from '#/lib/utils'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/help/records')({
  component: RecordsArticle,
})

type StateKey =
  'draft' | 'progress' | 'review' | 'approved' | 'returned' | 'amendment'

const states: Record<StateKey, { tone: Tone; label: string; detail: string }> =
  {
    draft: {
      tone: 'draft',
      label: t('settings.help.records.draft'),
      detail: t('settings.help.records.onlySee'),
    },
    progress: {
      tone: 'progress',
      label: t('settings.help.records.progress'),
      detail: t('settings.help.records.teamEditAutosaves'),
    },
    review: {
      tone: 'review',
      label: t('settings.help.records.review'),
      detail: t('settings.help.records.lockedAuthor'),
    },
    approved: {
      tone: 'ok',
      label: t('settings.help.records.approvedSigned'),
      detail: t('settings.help.records.lockedPdfHash'),
    },
    returned: {
      tone: 'warn',
      label: t('settings.help.records.returned'),
      detail: t('settings.help.records.commentsResolve'),
    },
    amendment: {
      tone: 'progress',
      label: t('settings.help.records.amendmentVersion2'),
      detail: t('settings.help.records.copyReasonNew'),
    },
  }

const moves = {
  start: t('settings.help.records.start'),
  submit: t('common.actions.submit'),
  sign: t('settings.help.records.sign'),
  return: t('settings.help.records.return'),
  resubmit: t('settings.help.records.resubmitAfterEdits'),
  amend: t('settings.help.records.createAmendment'),
}

type Diagram = {
  id: string
  width: number
  height: number
  boxes: Record<StateKey, [x: number, y: number, width: number]>
  /** Arrows run straight or turn square corners, clear of every word. */
  arrows: string[]
  words: Record<
    keyof typeof moves,
    [x: number, y: number, anchor?: 'middle' | 'end']
  >
}

const BOX_HEIGHT = 56

/** Left to right, with the two ways back underneath. */
const wide: Diagram = {
  id: 'lifecycle-wide',
  width: 960,
  height: 226,
  boxes: {
    draft: [1, 8, 160],
    progress: [231, 8, 180],
    review: [481, 8, 180],
    approved: [731, 8, 220],
    returned: [441, 160, 180],
    amendment: [731, 160, 220],
  },
  arrows: [
    'M161 36H228',
    'M411 36H478',
    'M661 36H728',
    'M531 64V157',
    'M441 188H321V67',
    'M841 64V157',
    'M731 188H696V112H621V67',
  ],
  words: {
    start: [193, 28, 'middle'],
    submit: [443, 28, 'middle'],
    sign: [693, 28, 'middle'],
    return: [541, 116],
    resubmit: [313, 130, 'end'],
    amend: [851, 116],
  },
}

/** Top to bottom, for a phone or a narrow pane. */
const tall: Diagram = {
  id: 'lifecycle-tall',
  width: 354,
  height: 432,
  boxes: {
    draft: [1, 1, 198],
    progress: [1, 94, 198],
    review: [1, 187, 198],
    approved: [1, 280, 198],
    returned: [223, 94, 130],
    amendment: [1, 373, 198],
  },
  arrows: [
    'M40 57V91',
    'M40 150V184',
    'M40 243V277',
    'M40 336V370',
    'M199 205H281V153',
    'M223 122H202',
    'M199 401H215V225H202',
  ],
  words: {
    start: [50, 79],
    submit: [50, 172],
    sign: [50, 265],
    return: [289, 182],
    resubmit: [353, 84, 'end'],
    amend: [50, 358],
  },
}

function RecordsArticle() {
  return (
    <div className="min-h-full min-w-0 bg-surface">
      <PageHeader
        className="md:px-8"
        trail={[
          { label: t('settings.help.records.help'), link: { to: '/help' } },
          { label: t('settings.help.records.howRecordsWork') },
        ]}
        title={t('settings.help.records.howRecordsReviews')}
      />
      <article className="flex min-w-0 flex-col gap-4 px-4 py-6 md:px-8">
        <p className="m-0 text-prose">
          {t('settings.help.records.everyExperimentDataset')}
        </p>
        <div className="@container min-w-0 py-2">
          <StateDiagram diagram={wide} className="hidden @4xl:block" />
          <StateDiagram diagram={tall} className="@4xl:hidden" />
        </div>
        <SectionHeading id="signatures">
          {t('settings.help.records.signatures')}
        </SectionHeading>
        <p className="m-0 text-prose">
          {t('settings.help.records.signaturePasswordEntered')}
        </p>
        <SectionHeading id="reviews">
          {t('settings.help.records.whatReviewersSee')}
        </SectionHeading>
        <p className="m-0 text-prose">
          {t('settings.help.records.reviewersSeeChanges')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/settings/account/signature"
            className={buttonVariants({ variant: 'primary' })}
          >
            {t('settings.help.records.setUpSignature')}
          </Link>
          <Link to="/help/shortcuts" className={buttonVariants()}>
            {t('settings.help.records.keyboardShortcuts')}
          </Link>
        </div>
      </article>
    </div>
  )
}

function StateDiagram({
  diagram,
  className,
}: {
  diagram: Diagram
  className: string
}) {
  // SAFETY: Object.entries widens the keys of these literal records to string.
  const boxes = Object.entries(diagram.boxes) as [
    StateKey,
    Diagram['boxes'][StateKey],
  ][]

  // SAFETY: As above.
  const words = Object.entries(diagram.words) as [
    keyof typeof moves,
    Diagram['words'][keyof typeof moves],
  ][]

  return (
    <svg
      width={diagram.width}
      height={diagram.height}
      viewBox={`0 0 ${diagram.width} ${diagram.height}`}
      role="img"
      aria-label={t('settings.help.records.recordLifecycleDraftAria')}
      className={cn('max-w-full text-fg-muted', className)}
    >
      <defs>
        <marker
          id={diagram.id}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M0 0L8 4L0 8z" fill="currentColor" />
        </marker>
      </defs>
      <g stroke="currentColor" strokeWidth="1.2" fill="none">
        {diagram.arrows.map((d) => (
          <path key={d} d={d} markerEnd={`url(#${diagram.id})`} />
        ))}
      </g>
      {boxes.map(([key, [x, y, width]]) => (
        <g key={key}>
          <rect
            x={x}
            y={y}
            width={width}
            height={BOX_HEIGHT}
            rx="6"
            fill="var(--color-surface)"
            stroke="var(--color-border-strong)"
          />
          <DotGlyph tone={states[key].tone} cx={x + 16} cy={y + 21} />
          <text
            x={x + 28}
            y={y + 25}
            fontSize="13"
            fontWeight="600"
            fill="var(--color-fg)"
          >
            {states[key].label}
          </text>
          <text x={x + 11} y={y + 44} fontSize="11" fill="currentColor">
            {states[key].detail}
          </text>
        </g>
      ))}
      <g fontSize="11" fill="currentColor">
        {words.map(([key, [x, y, anchor]]) => (
          <text key={key} x={x} y={y} textAnchor={anchor}>
            {moves[key]}
          </text>
        ))}
      </g>
    </svg>
  )
}
