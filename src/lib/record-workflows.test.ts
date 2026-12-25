import { describe, expect, it } from 'vitest'

import {
  STATUS_CATEGORIES,
  kindHasWorkflow,
  recordWorkflowSchema,
  statusCategory,
} from './record-workflows'
import { CATEGORY_TONES } from '#/lib/status-tone'

describe('statusCategory', () => {
  it('reads the workflow’s own category first', () => {
    const workflow = {
      statuses: [
        {
          key: 'with_qa',
          label: 'With QA',
          category: 'in_review' as const,
          position: 1,
          isInitial: false,
          setBy: null,
        },
      ],
    }

    expect(statusCategory('experiment', 'with_qa', workflow)).toBe('in_review')
    expect(statusCategory('experiment', 'with_qa')).toBe('active')
  })

  it('gives today’s keys their meaning', () => {
    expect(statusCategory('experiment', 'returned')).toBe('active')
    expect(statusCategory('experiment', 'approved')).toBe('done')
    expect(statusCategory('report', 'archived')).toBe('done')
    expect(statusCategory('protocol_template', 'active')).toBe('done')
    expect(statusCategory('study', 'active')).toBe('active')
    expect(statusCategory('incident', 'cancelled')).toBe('cancelled')
  })

  it('has no category for stock and files', () => {
    for (const kind of ['sample', 'material', 'file']) {
      expect(kindHasWorkflow(kind)).toBe(false)
      expect(statusCategory(kind, 'available')).toBeNull()
    }
  })
})

describe('categories', () => {
  it('each draw a ring', () => {
    for (const category of STATUS_CATEGORIES)
      expect(CATEGORY_TONES[category]).toBeTruthy()
  })
})

describe('recordWorkflowSchema', () => {
  it('reads what api.record_workflow returns', () => {
    const parsed = recordWorkflowSchema.parse({
      id: null,
      kind: 'experiment',
      source: 'built_in',
      preset: 'reviewed',
      needsReview: false,
      needsSignature: false,
      reasonWhenBackwards: true,
      requiredFields: [],
      movedBy: 'editors',
      version: 0,
      canManage: false,
      statuses: [
        {
          key: 'draft',
          label: 'Draft',
          category: 'not_started',
          position: 0,
          isInitial: true,
          setBy: null,
        },
      ],
    })

    expect(parsed.statuses[0]?.category).toBe('not_started')
  })
})
