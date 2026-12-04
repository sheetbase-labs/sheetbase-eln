import type { LinkProps } from '@tanstack/react-router'

import { t } from '#/copy'

interface Section {
  link: LinkProps
  label: string
}

interface SectionTable {
  [segment: string]: Section
}

const SECTIONS: SectionTable = {
  inbox: { link: { to: '/inbox' }, label: t('settings.shell.notFound.inbox') },
  schedule: {
    link: { to: '/schedule' },
    label: t('settings.shell.notFound.schedule'),
  },
  projects: {
    link: { to: '/projects' },
    label: t('settings.shell.notFound.projects'),
  },
  experiments: {
    link: { to: '/experiments' },
    label: t('settings.shell.notFound.experiments'),
  },
  protocols: {
    link: { to: '/protocols' },
    label: t('settings.shell.notFound.protocols'),
  },
  templates: {
    link: { to: '/templates' },
    label: t('settings.shell.notFound.templates'),
  },
  samples: {
    link: { to: '/samples' },
    label: t('settings.shell.notFound.samples'),
  },
  materials: {
    link: { to: '/materials' },
    label: t('settings.shell.notFound.materials'),
  },
  datasets: {
    link: { to: '/datasets' },
    label: t('settings.shell.notFound.datasets'),
  },
  analysis: {
    link: { to: '/analysis' },
    label: t('settings.shell.notFound.analysis'),
  },
  pipelines: {
    link: { to: '/pipelines' },
    label: t('settings.shell.notFound.pipelines'),
  },
  models: {
    link: { to: '/models' },
    label: t('settings.shell.notFound.models'),
  },
  instruments: {
    link: { to: '/instruments' },
    label: t('settings.shell.notFound.instruments'),
  },
  settings: {
    link: { to: '/settings' },
    label: t('settings.shell.notFound.settings'),
  },
  help: { link: { to: '/help' }, label: t('settings.shell.notFound.help') },
}

export function sectionForPath(pathname: string): Section | null {
  const segment = pathname.split('/').filter(Boolean)[0]

  if (!segment) return null

  return SECTIONS[segment] ?? null
}
