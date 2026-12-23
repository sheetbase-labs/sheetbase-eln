import { useMemo } from 'react'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Status } from '#/components/ui/status'
import { Inspector } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { BoardButton } from '#/features/pipelines/board/board'
import '#/features/pipelines/board/version-file.css'
import { useWorkspaceMemberNames } from '#/components/pipelines/pipelines-data'
import { usePipelineEditor } from '#/components/pipelines/step-list/use-pipeline-editor'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import { applyFix } from '#/lib/pipelines/version-file'
import type { FileProblem } from '#/lib/pipelines/version-file'
import type { FileBlock, FileFacts } from '#/lib/pipelines/version-file-facts'
import { readFileFacts } from '#/lib/pipelines/version-file-facts'

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(t('features.pipelineVersionFile.sidebar.copied'))
  } catch {
    toast.error(t('features.pipelineVersionFile.sidebar.copyFailed'))
  }
}

const span = (block: FileBlock) =>
  block.from === block.to
    ? t('features.pipelineVersionFile.sidebar.line', { line: block.from })
    : t('features.pipelineVersionFile.sidebar.lines', {
        from: block.from,
        to: block.to,
      })

function Row({
  icon,
  children,
  where,
}: {
  icon: 'download' | 'edit' | 'copy' | 'warn'
  children: React.ReactNode
  where?: React.ReactNode
}) {
  return (
    <li>
      <Icon name={icon} size={12} />
      <span>{children}</span>
      <span className="p">{where}</span>
    </li>
  )
}

function lastPushLabel(
  draft: ReturnType<typeof usePipelineEditor>['draft'],
  members: ReturnType<typeof useWorkspaceMemberNames>,
): string | null {
  if (!draft?.pushed_at) return null

  const who = draft.pushed_by_user_id
    ? (members.data?.[draft.pushed_by_user_id] ?? '')
    : ''

  const key = draft.push_commit
    ? who
      ? 'features.pipelineVersionFile.sidebar.lastPushCommit'
      : 'features.pipelineVersionFile.sidebar.lastPushNobodyCommit'
    : who
      ? 'features.pipelineVersionFile.sidebar.lastPush'
      : 'features.pipelineVersionFile.sidebar.lastPushNobody'

  return t(key, {
    who,
    when: formatNotebookDateTime(draft.pushed_at, { zone: true }),
    commit: draft.push_commit?.slice(0, 7) ?? '',
  })
}

function ProblemsSection({
  problems,
  fileText,
  setFileText,
  jump,
}: {
  problems: readonly FileProblem[]
  fileText: string
  setFileText: (text: string) => void
  jump: ((line: number, column: number) => void) | undefined
}) {
  return (
    <div>
      <SectionHeading
        as="h3"
        level="group"
        action={
          <Status
            tone={problems.length ? 'bad' : 'ok'}
            className="text-label text-fg"
          >
            {problems.length
              ? t('features.pipelineVersionFile.sidebar.errors', {
                  count: problems.length,
                })
              : t('features.pipelineVersionFile.sidebar.noProblems')}
          </Status>
        }
      >
        {t('features.pipelineVersionFile.sidebar.problems')}
      </SectionHeading>
      {problems.length ? (
        <>
          <ul className="pls-cn pls-first">
            {problems.map((problem) => {
              const fix = problem.fix

              return (
                <li key={`${problem.line}:${problem.column}`}>
                  <Icon name="warn" size={12} />
                  <button
                    type="button"
                    className="pls-jump"
                    onClick={() => jump?.(problem.line, problem.column)}
                  >
                    {t('features.pipelineVersionFile.sidebar.problemRow', {
                      line: problem.line,
                      message: problem.message,
                    })}
                  </button>
                  {fix ? (
                    <button
                      type="button"
                      className="pls-fix"
                      onClick={() => setFileText(applyFix(fileText, fix))}
                    >
                      {fix.label}
                    </button>
                  ) : (
                    <span />
                  )}
                </li>
              )
            })}
          </ul>
          <p className="sd pls-first">
            {t('features.pipelineVersionFile.sidebar.problemsNote')}
          </p>
        </>
      ) : null}
    </div>
  )
}

function stepKind(kind: string) {
  const labels = {
    sql: t('features.pipelineVersionFile.sidebar.stepKinds.sql'),
    python: t('features.pipelineVersionFile.sidebar.stepKinds.python'),
    web_call: t('features.pipelineVersionFile.sidebar.stepKinds.web_call'),
    remote_job: t('features.pipelineVersionFile.sidebar.stepKinds.remote_job'),
    check_ranges: t(
      'features.pipelineVersionFile.sidebar.stepKinds.check_ranges',
    ),
    ask: t('features.pipelineVersionFile.sidebar.stepKinds.ask'),
    eln: t('features.pipelineVersionFile.sidebar.stepKinds.eln'),
    plugin: t('features.pipelineVersionFile.sidebar.stepKinds.plugin'),
    action: t('features.pipelineVersionFile.sidebar.stepKinds.action'),
    notify: t('features.pipelineVersionFile.sidebar.stepKinds.notify'),
  } satisfies Record<string, string>

  return (
    new Map<string, string>(Object.entries(labels)).get(kind) ??
    kind.replaceAll('_', ' ')
  )
}

function outlineLabel(key: string) {
  const labels = {
    include: t('features.pipelineVersionFile.sidebar.outlineKeys.include'),
    parameters: t(
      'features.pipelineVersionFile.sidebar.outlineKeys.parameters',
    ),
    starts: t('features.pipelineVersionFile.sidebar.outlineKeys.starts'),
    inputs: t('features.pipelineVersionFile.sidebar.outlineKeys.inputs'),
    steps: t('features.pipelineVersionFile.sidebar.outlineKeys.steps'),
    outputs: t('features.pipelineVersionFile.sidebar.outlineKeys.outputs'),
    output: t('features.pipelineVersionFile.sidebar.outlineKeys.output'),
    notify: t('features.pipelineVersionFile.sidebar.outlineKeys.notify'),
  } satisfies Record<string, string>

  return new Map<string, string>(Object.entries(labels)).get(key) ?? key
}

function OutlineSection({
  facts,
  jump,
}: {
  facts: FileFacts
  jump: ((line: number, column: number) => void) | undefined
}) {
  if (!facts.outline.length) return null

  return (
    <div>
      <SectionHeading as="h4" level="small" className="mb-2">
        {t('features.pipelineVersionFile.sidebar.outline')}
      </SectionHeading>
      <ul className="pls-cn pls-outline">
        {facts.outline.map((item) => (
          <li key={item.key}>
            <span />
            <button
              type="button"
              className="pls-jump"
              onClick={() => jump?.(item.line, 1)}
            >
              {outlineLabel(item.key)}
            </button>
            <span className="p">{item.line}</span>
            {item.key === 'steps'
              ? facts.steps.map((step) => (
                  <button
                    key={step.line}
                    type="button"
                    className="pls-jump pls-sub"
                    aria-label={t(
                      'features.pipelineVersionFile.sidebar.jumpTo',
                      {
                        line: step.line,
                      },
                    )}
                    onClick={() => jump?.(step.line, 1)}
                  >
                    <b>{step.id}</b> {stepKind(step.kind)}
                    <span className="p">{step.line}</span>
                  </button>
                ))
              : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConnectionsSection({
  facts,
  jump,
}: {
  facts: FileFacts
  jump: ((line: number, column: number) => void) | undefined
}) {
  if (!facts.references.length) return null

  return (
    <div>
      <SectionHeading as="h4" level="small" className="mb-2">
        {t('features.pipelineVersionFile.sidebar.connections')}
      </SectionHeading>
      <ul className="pls-cn">
        {facts.references.map((ref) => (
          <li key={`${ref.type}:${ref.name}:${ref.line}`}>
            <Icon name={ref.type === 'secret' ? 'key' : 'link'} size={12} />
            <button
              type="button"
              className="pls-jump"
              onClick={() => jump?.(ref.line, 1)}
            >
              {ref.type === 'secret'
                ? ref.name
                : t('features.pipelineVersionFile.sidebar.connectionRow', {
                    name: ref.name,
                  })}
            </button>
            <span className="p">
              {ref.type === 'secret'
                ? t('features.pipelineVersionFile.sidebar.valueHidden')
                : t('features.pipelineVersionFile.sidebar.line', {
                    line: ref.line,
                  })}
            </span>
          </li>
        ))}
      </ul>
      <p className="sd pls-first">
        {t('features.pipelineVersionFile.sidebar.connectionsNote')}
      </p>
    </div>
  )
}

function OnlyInFile({ facts }: { facts: FileFacts }) {
  const only = [
    facts.outputs && facts.outputs.count > 1 ? (
      <Row key="o" icon="download" where={span(facts.outputs)}>
        {t('features.pipelineVersionFile.sidebar.outputs', {
          count: facts.outputs.count,
        })}
      </Row>
    ) : null,
    facts.parameters ? (
      <Row key="p" icon="edit" where={span(facts.parameters)}>
        {t('features.pipelineVersionFile.sidebar.parameters', {
          count: facts.parameters.count,
        })}
      </Row>
    ) : null,
    facts.include ? (
      <Row key="i" icon="copy" where={span(facts.include)}>
        {t('features.pipelineVersionFile.sidebar.include', {
          names: facts.include.names.join(', '),
        })}
      </Row>
    ) : null,
  ].filter(Boolean)

  return (
    <div>
      <SectionHeading as="h4" level="small" className="mb-2 font-medium">
        {t('features.pipelineVersionFile.sidebar.onlyInFile')}
      </SectionHeading>
      {only.length ? (
        <ul className="pls-cn">{only}</ul>
      ) : (
        <p className="sd m-0">
          {t('features.pipelineVersionFile.sidebar.onlyNone')}
        </p>
      )}
    </div>
  )
}

function AboutSection({
  facts,
  command,
  lastPush,
}: {
  facts: FileFacts
  command: string
  lastPush: string | null
}) {
  return (
    <div className="pls-about">
      <p className="pls-kick">
        {t('features.pipelineVersionFile.sidebar.about')}
      </p>

      <OnlyInFile facts={facts} />

      <div>
        <SectionHeading as="h4" level="small" className="mb-2 font-medium">
          {t('features.pipelineVersionFile.sidebar.starts')}
        </SectionHeading>
        <p className="sd m-0">
          {facts.starts
            ? t('features.pipelineVersionFile.sidebar.startsHere', {
                lines: span(facts.starts),
              })
            : t('features.pipelineVersionFile.sidebar.startsNone')}
        </p>
      </div>

      <div>
        <SectionHeading as="h4" level="small" className="mb-2 font-medium">
          {t('features.pipelineVersionFile.sidebar.secrets')}
        </SectionHeading>
        <p className="sd m-0">
          {facts.secrets.length
            ? t('features.pipelineVersionFile.sidebar.secretsNames', {
                name: facts.secrets[0],
              })
            : t('features.pipelineVersionFile.sidebar.secretsNone')}
        </p>
      </div>

      <div>
        <SectionHeading as="h4" level="small" className="mb-2 font-medium">
          {t('features.pipelineVersionFile.sidebar.push')}
        </SectionHeading>
        <Card tone="muted" padding="none" className="pls-code">
          <span>{command}</span>
          <BoardButton
            variant="quiet"
            size="sm"
            iconOnly
            icon="copy"
            aria-label={t('features.pipelineVersionFile.sidebar.copyCommand')}
            onClick={() => void copy(command)}
          />
        </Card>
        <p className="sd pls-first">
          {lastPush ? `${lastPush} ` : ''}
          {t('features.pipelineVersionFile.sidebar.pushNote')}
        </p>
      </div>

      <p className="sd pls-never">
        <Icon name="lock" size={12} />
        <span>{t('features.pipelineVersionFile.sidebar.neverSteps')}</span>
      </p>
    </div>
  )
}

function SidebarSections() {
  const editor = usePipelineEditor()
  const { fileCheck, definition, fileText, setFileText, draft } = editor
  const members = useWorkspaceMemberNames()
  const problems = fileCheck?.problems ?? []
  const facts = useMemo(() => readFileFacts(fileText), [fileText])
  const pipeline = definition.data?.display_id ?? definition.data?.key ?? ''
  const file = `${definition.data?.key ?? 'pipeline'}.yaml`
  const command = `sheetbase push ${pipeline} ${file}`

  return (
    <>
      <ProblemsSection
        problems={problems}
        fileText={fileText}
        setFileText={setFileText}
        jump={editor.fileJump.current ?? undefined}
      />
      <OutlineSection
        facts={facts}
        jump={editor.fileJump.current ?? undefined}
      />
      <ConnectionsSection
        facts={facts}
        jump={editor.fileJump.current ?? undefined}
      />
      <AboutSection
        facts={facts}
        command={command}
        lastPush={lastPushLabel(draft, members)}
      />
    </>
  )
}

export function VersionFileSidebar() {
  return (
    <Inspector
      label={t('features.pipelineVersionFile.sidebar.aria')}
      width={290}
      open={false}
      className="pb-scope pls-side"
    >
      <SidebarSections />
    </Inspector>
  )
}

export function VersionFileStacked() {
  return (
    <div
      aria-label={t('features.pipelineVersionFile.sidebar.aria')}
      role="region"
      className="pb-scope pls-side pls-stacked"
    >
      <SidebarSections />
    </div>
  )
}
