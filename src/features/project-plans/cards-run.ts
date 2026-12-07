import type { DataClient } from '#/lib/data-client'
import type { ProjectPlansAction } from './cards'
import type { FeatureActionResult } from '../define'

const TEMPLATES = '/settings/lab/milestone-templates'

export async function runProjectPlansAction(
  client: DataClient,
  action: ProjectPlansAction,
): Promise<FeatureActionResult | undefined> {
  const plan = (projectId: string) => `/projects/${projectId}/milestones`

  switch (action.kind) {
    case 'phase.update':
      await client.rpc('update_study_workstream', {
        p_workstream_id: action.phaseId,
        p_name: action.name,
        p_color: action.color,
      })

      return { openHref: plan(action.projectId) }
    case 'phase.reorder':
      await client.rpc('reorder_study_workstreams', {
        p_project_id: action.projectId,
        p_workstream_ids: action.phaseIds,
      })

      return { openHref: plan(action.projectId) }
    case 'phase.delete':
      await client.rpc('delete_study_workstream', {
        p_workstream_id: action.phaseId,
      })

      return { openHref: plan(action.projectId) }
    case 'milestone_template.create': {
      const made = await client.rpc<{ id: string }>(
        'create_milestone_template',
        {
          p_workspace_id: action.workspaceId,
          p_name: action.name,
          p_description: action.description,
          p_phases: action.phases,
          p_milestones: action.milestones,
        },
      )

      return { openHref: `${TEMPLATES}?template=${made.id}` }
    }

    case 'milestone_template.update':
      await client.rpc('update_milestone_template', {
        p_template_id: action.templateId,
        p_expected_version: action.expectedVersion,
        p_name: action.name,
        p_description: action.description,
        p_phases: action.phases,
        p_milestones: action.milestones,
      })

      return { openHref: `${TEMPLATES}?template=${action.templateId}` }
    case 'milestone_template.delete':
      await client.rpc('delete_milestone_template', {
        p_template_id: action.templateId,
      })

      return { openHref: TEMPLATES }
    case 'milestone_template.save_plan': {
      const made = await client.rpc<{ id: string }>(
        'save_project_plan_as_milestone_template',
        {
          p_project_id: action.projectId,
          p_name: action.name,
          p_description: action.description,
        },
      )

      return { openHref: `${TEMPLATES}?template=${made.id}` }
    }

    case 'milestone_template.apply':
      await client.rpc('apply_milestone_template', {
        p_project_id: action.projectId,
        p_template_id: action.templateId,
        p_start_date: action.startDate,
      })

      return { openHref: plan(action.projectId) }
  }
}
