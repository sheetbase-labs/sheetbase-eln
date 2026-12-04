import type { ExtensionManifest } from '../manifest'

export const SAMPLE_EXTENSION_KEY = 'sample-panel'

export const SAMPLE_EXTENSION_MANIFEST = {
  id: 'sheetbase.sample-panel',
  name: 'Sample Panel',
  version: '1.0.0',
  source: 'dev:sheetbase-sample-panel',

  compatibleWith: '*',
  capabilities: [],
  scopes: ['projects:read'],
  contributions: {
    'object-actions': [{ id: 'open-panel', title: 'Open sample panel' }],
    panels: [{ id: 'sample-panel', title: 'Sample panel' }],
    commands: [{ id: 'sample-overview', title: 'Open sample overview' }],
  },
} as const satisfies {
  id: string
  name: string
  version: string
  source: string
  compatibleWith: string
  capabilities: ExtensionManifest['capabilities']
  scopes: ExtensionManifest['scopes']
  contributions: Record<string, Array<{ id: string; title: string }>>
}
