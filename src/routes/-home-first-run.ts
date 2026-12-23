import type { UseQueryResult } from '@tanstack/react-query'

import { t } from '#/copy'

export interface FirstRunProject {
  id: string
  title: string
  accessLevel: string
}

export interface FirstRunInput {
  workspaceName: string
  accountHint?: string
  signatureCertified: boolean
  projects: FirstRunProject[]
  hasOpenedProject: boolean
  hasExperiment: boolean

  role?: string

  memberCount?: number

  setupDone?: boolean

  regulatedLab?: boolean
}

export interface FirstRunStep {
  label: string
  hint: string
  done: boolean
  actionLabel?: string
  actionTo?: string
}

export function firstRunSteps(input: FirstRunInput): FirstRunStep[] {
  const project = input.projects.at(0)

  const administers = input.role === 'owner' || input.role === 'admin'
  const readOnly = input.role === 'viewer' || input.role === 'client_viewer'
  const reviewOnly = input.role === 'reviewer'

  const steps: FirstRunStep[] = [
    {
      label: t('projects.home.firstRun.accountCreated'),
      hint:
        input.accountHint ??
        t('projects.home.firstRun.joined', { workspace: input.workspaceName }),
      done: true,
    },
    ...(input.role === 'owner' && input.setupDone !== undefined
      ? [
          {
            label: t('projects.home.firstRun.setup'),
            hint: t('projects.home.firstRun.setupHint'),
            done: input.setupDone,
            actionLabel: t('projects.home.firstRun.setupAction'),
            actionTo: '/?setup=1',
          },
        ]
      : []),
    ...(administers
      ? [
          {
            label: t('projects.home.firstRun.invite'),
            hint: t('projects.home.firstRun.inviteHint'),
            done: (input.memberCount ?? 1) > 1,
            actionLabel: t('projects.home.firstRun.invite'),
            actionTo: '/settings/workspace/members?invite=admin',
          },
        ]
      : []),
    {
      label: t('projects.home.firstRun.signature'),
      hint:
        input.regulatedLab === false
          ? t('projects.home.firstRun.signatureHintSelf')
          : administers
            ? t('projects.home.firstRun.signatureHintAdmin')
            : t('projects.home.firstRun.signatureHintMember'),
      done: input.signatureCertified,
      actionLabel: 'Set up signature',
      actionTo: '/settings/account/signature',
    },
    {
      label:
        administers && !project
          ? t('projects.home.firstRun.createFirstProject')
          : t('projects.home.firstRun.openFirstProject'),
      hint: project
        ? t('projects.home.firstRun.addedTo', { title: project.title })
        : administers
          ? t('projects.home.firstRun.projectHintAdmin')
          : t('projects.home.firstRun.projectHintMember'),
      done: input.hasOpenedProject,
      actionLabel: project
        ? t('projects.home.firstRun.openProject')
        : administers
          ? t('projects.home.firstRun.createProject')
          : t('projects.home.firstRun.browseProjects'),
      actionTo: project
        ? `/projects/${project.id}`
        : administers
          ? '/projects?new=true'
          : '/projects',
    },
    {
      label: t('projects.home.firstRun.experiment'),
      hint: t('projects.home.firstRun.experimentHint'),
      done: input.hasExperiment,
      actionLabel: t('projects.home.firstRun.browseTemplates'),
      actionTo: '/templates',
    },
  ]

  if (readOnly) {
    return steps.filter(
      (step) =>
        step.actionTo !== '/settings/account/signature' &&
        step.actionTo !== '/templates',
    )
  }

  if (reviewOnly) {
    return steps.flatMap((step) => {
      if (step.actionTo === '/templates') return []

      return [
        step.actionTo?.startsWith('/projects')
          ? {
              ...step,
              hint: `${step.hint} ${t('projects.home.firstRun.reviewsArrive')}`,
            }
          : step,
      ]
    })
  }

  return steps
}

export function firstRunProgress(steps: FirstRunStep[]) {
  return { done: steps.filter((step) => step.done).length, total: steps.length }
}

export type HomeQueryState = Pick<
  UseQueryResult<unknown>,
  'isError' | 'isPending' | 'refetch'
>

export interface HomeSection {
  label: string
  queries: HomeQueryState[]
}

export function unavailableSections(
  sections: readonly HomeSection[],
): HomeSection[] {
  return sections.filter((section) =>
    section.queries.some((query) => query.isError),
  )
}
