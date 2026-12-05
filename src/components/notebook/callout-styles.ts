import type { IconName } from '#/components/icons'
import { z } from 'zod'

export interface CalloutStyle {
  container: string
  icon: IconName
  iconClass: string
}

export const CALLOUT_STYLES = {
  info: {
    container: 'bg-info/[0.07] text-fg',
    icon: 'info',
    iconClass: 'text-info',
  },
  warning: {
    container: 'bg-warning/[0.09] text-fg',
    icon: 'warn',
    iconClass: 'text-warning-text',
  },
  danger: {
    container: 'bg-destructive/[0.07] text-fg',
    icon: 'warn',
    iconClass: 'text-danger-text',
  },
  note: {
    container: 'bg-success/[0.07] text-fg',
    icon: 'comment',
    iconClass: 'text-success-text',
  },
} satisfies Record<CalloutVariant, CalloutStyle>

export const CALLOUT_VARIANTS = ['info', 'warning', 'note', 'danger'] as const

export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number]

export const CALLOUT_VARIANT_LABELS: Record<CalloutVariant, string> = {
  info: 'Information',
  warning: 'Warning',
  note: 'Note',
  danger: 'Danger',
}

const calloutVariant = z.enum(CALLOUT_VARIANTS).catch('info')
export const calloutVariantOf = calloutVariant.parse.bind(calloutVariant)
