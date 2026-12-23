import { describe, expect, it, vi } from 'vitest'

import {
  STARTER_TEMPLATE_KEYS,
  starterTemplateConfiguration,
  starterTemplateKey,
  installStarterTemplates,
} from './starter-templates'
import { notebookTemplateConfigurationSchema } from './notebook-template'
import { createDataClient } from './data-client'
import type { DataClient } from './data-client'

const WS = '00000000-0000-4000-8000-000000000001'

describe('starter templates', () => {
  it('builds a valid configuration for every starter', () => {
    for (const key of STARTER_TEMPLATE_KEYS) {
      const configuration = starterTemplateConfiguration(key)

      expect(
        notebookTemplateConfigurationSchema.safeParse(configuration).success,
      ).toBe(true)
      expect(configuration.placements.length).toBeGreaterThan(3)
    }
  })

  it('adds the chosen templates once and leaves the ones the lab already has', async () => {
    const created: string[] = []

    const version = (n: number) => ({
      id: `00000000-0000-4000-8000-0000000000a${n}`,
      template_id: `00000000-0000-4000-8000-0000000000b${n}`,
      version: 1,
      lifecycle: 'draft',
      configuration_format_version: 1,
      configuration: starterTemplateConfiguration('general_experiment'),
      revision: 1,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      created_by_user_id: null,
      updated_by_user_id: null,
      published_at: null,
      published_by_user_id: null,
      reason: null,
      signed_by_user_id: null,
      signed_meaning: null,
      signed_at: null,
      retired_at: null,
      retired_by_user_id: null,
    })

    const wireTemplate = (key: string, n: number) => ({
      id: `00000000-0000-4000-8000-0000000000b${n}`,
      workspace_id: WS,
      key,
      name: key,
      description: null,
      display_id: null,
      lifecycle: 'active',
      revision: 1,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      created_by_user_id: null,
      updated_by_user_id: null,
    })

    const rpc = vi
      .fn()
      .mockImplementation(async (name: string, args: { p_key?: string }) => {
        if (name === 'create_notebook_template') {
          created.push(args.p_key ?? '')

          return {
            template: wireTemplate(args.p_key ?? '', 1),
            version: version(1),
          }
        }

        return { ...version(1), lifecycle: 'published' }
      })

    const client: DataClient = {
      ...createDataClient(),
      list: vi
        .fn()
        .mockResolvedValue([
          wireTemplate(starterTemplateKey('general_experiment'), 2),
        ]),
      rpc,
    }

    await installStarterTemplates(
      WS,
      ['general_experiment', 'cell_culture'],
      client,
    )

    expect(created).toEqual([starterTemplateKey('cell_culture')])
    expect(rpc).toHaveBeenCalledWith(
      'publish_notebook_template_version',
      expect.objectContaining({ p_reason: 'Starter template' }),
    )
  })
})
