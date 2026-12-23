import { z } from 'zod'

import type { EnterpriseAdapterId } from './types'
import type { ConnectorWire } from '../types'

export type ConnectorConfigField = {
  name: string
  label: string
  hint?: string
  required?: boolean
  kind: 'text' | 'port' | 'select' | 'boolean'
  defaultOn?: boolean
  options?: readonly string[]
}

export const CONNECTOR_CONFIG_FIELDS: Record<
  EnterpriseAdapterId,
  readonly ConnectorConfigField[]
> = {
  s3: [
    { name: 'bucket', label: 'Bucket', required: true, kind: 'text' },
    {
      name: 'prefix',
      label: 'Prefix',
      hint: 'Only keys under this folder are listed and imported.',
      kind: 'text',
    },
    {
      name: 'endpoint',
      label: 'Endpoint URL',
      hint: 'Leave empty for AWS S3. Needed for S3-compatible stores.',
      kind: 'text',
    },
    { name: 'region', label: 'Region', kind: 'text' },
    {
      name: 'forcePathStyle',
      label: 'Use path-style addressing',
      hint: 'Required by most non-AWS stores.',
      kind: 'boolean',
    },
  ],
  postgres: [
    { name: 'host', label: 'Host', required: true, kind: 'text' },
    { name: 'port', label: 'Port', required: true, kind: 'port' },
    { name: 'database', label: 'Database', required: true, kind: 'text' },
    {
      name: 'sslMode',
      label: 'SSL mode',
      kind: 'select',
      options: ['disable', 'prefer', 'require'],
    },
  ],
  trino: [
    { name: 'host', label: 'Host', required: true, kind: 'text' },
    { name: 'port', label: 'Port', required: true, kind: 'port' },
    {
      name: 'catalog',
      label: 'Catalog',
      hint: 'The Trino catalog to read, for example the Iceberg one.',
      required: true,
      kind: 'text',
    },
    {
      name: 'tls',
      label: 'Use TLS',
      hint: 'Required before a password is sent.',
      kind: 'boolean',
      defaultOn: true,
    },
  ],
}

export type ConnectorConfigValues = Record<string, string | boolean>

export function configFormValues(
  adapter: EnterpriseAdapterId,
  config: ConnectorWire['config'],
) {
  const values: ConnectorConfigValues = {}

  for (const field of CONNECTOR_CONFIG_FIELDS[adapter]) {
    const raw = config[field.name]

    if (field.kind === 'boolean')
      values[field.name] =
        field.name in config ? Boolean(raw) : Boolean(field.defaultOn)
    else if (field.kind === 'select')
      values[field.name] = z.string().catch('disable').parse(raw)
    else
      values[field.name] = String(
        z.union([z.string(), z.number()]).catch('').parse(raw),
      )
  }

  return values
}

function validateField(
  field: ConnectorConfigField,
  value: string | boolean | undefined,
): string | null {
  const text = z.string().trim().catch('').parse(value)

  if (field.required && !text) return `${field.label} is required.`

  if (field.kind === 'port') {
    const port = Number(text)

    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return 'Enter a port between 1 and 65535.'
  }

  if (
    field.name === 'bucket' &&
    text &&
    !/^[a-z0-9][a-z0-9._-]{1,251}$/i.test(text)
  )
    return 'Use a valid bucket name (letters, numbers, dots, hyphens).'

  return null
}

export function missingConfigLabels(
  adapter: EnterpriseAdapterId,
  config: ConnectorWire['config'],
): string[] {
  const values = configFormValues(adapter, config)

  return CONNECTOR_CONFIG_FIELDS[adapter]
    .filter(
      (field) =>
        field.required && validateField(field, values[field.name]) !== null,
    )
    .map((field) => field.label.toLowerCase())
}

export type BuiltConnectorConfig =
  | { ok: true; config: ConnectorWire['config'] }
  | { ok: false; errors: Record<string, string> }

export function buildConnectorConfig(
  adapter: EnterpriseAdapterId,
  existing: ConnectorWire['config'],
  values: ConnectorConfigValues,
): BuiltConnectorConfig {
  const errors: Record<string, string> = {}
  const config = { ...existing }

  for (const field of CONNECTOR_CONFIG_FIELDS[adapter]) {
    const value = values[field.name]
    const error = validateField(field, value)

    if (error) {
      errors[field.name] = error
      continue
    }

    const text = z.string().trim().catch('').parse(value)

    if (field.kind === 'boolean') config[field.name] = Boolean(value)
    else if (field.kind === 'port') config[field.name] = Number(text)
    else if (text) config[field.name] = text
    else delete config[field.name]
  }

  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, config }
}
