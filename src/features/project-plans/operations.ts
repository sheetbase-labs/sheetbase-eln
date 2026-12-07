import {
  assistantToolsFrom,
  defineOperations,
  input,
} from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const PHASE_UPDATE_TOOL = 'sheetbase.project.phase_update'
export const PHASE_REORDER_TOOL = 'sheetbase.project.phase_reorder'
export const PHASE_DELETE_TOOL = 'sheetbase.project.phase_delete'

export const MILESTONE_TEMPLATE_CREATE_TOOL =
  'sheetbase.milestone_template.create'

export const MILESTONE_TEMPLATE_UPDATE_TOOL =
  'sheetbase.milestone_template.update'

export const MILESTONE_TEMPLATE_DELETE_TOOL =
  'sheetbase.milestone_template.delete'

export const MILESTONE_TEMPLATE_SAVE_PLAN_TOOL =
  'sheetbase.milestone_template.save_plan'

export const MILESTONE_TEMPLATE_APPLY_TOOL =
  'sheetbase.milestone_template.apply'

export const MILESTONE_TEMPLATE_READ_TOOL = 'sheetbase.milestone_template.read'

const DOCS = 'project-plans-api.md'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const workspace = (): OperationInput => ({
  ...input('p_workspace_id', 'uuid'),
  server: 'workspace',
  description: 'Your workspace id.',
})

const card = (tool: string) => ({
  tool,
  presentation: 'card' as const,
  vocabulary: 'propose' as const,
})

const PHASES =
  'The phases in timeline order: `[{"name", "color"?}]`, or names alone (`["Upstream", "Downstream"]`). At most 50, names unique.'

const MILESTONES =
  'The milestones: `[{"title", "offsetDays", "phase"?, "clientVisible"?, "description"?, "conditions"?}]`. `offsetDays` is the whole number of days after the start date it is due (0 to 3650); `phase` is the name of one of the phases, or null; `conditions` are the names of what must be met. At least 1, at most 200.'

const WRITER =
  'Anyone who can write in the workspace may do it. A token acts as the person it belongs to.'

export const PROJECT_PLAN_OPERATIONS = defineOperations([
  {
    name: 'update_study_workstream',
    label: 'Rename or recolour a phase',
    summary: 'Rename or recolour a phase',
    description:
      'Changes a phase of a project plan (a `study_workstreams` row, also a lane of the study planner): its name, unique within the project, or its colour (an empty colour clears it). Leave a field out to keep it. Needs to edit the project. Returns the phase. Sends `study.workstream.updated`.',
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      note('p_workstream_id', 'uuid', 'The phase (`study_workstreams.id`).'),
      note('p_name', 'text', 'The new name, 1 to 200 characters.', false, true),
      note(
        'p_color',
        'text',
        'A colour such as `#2f6fd0`; an empty one clears it.',
        false,
        true,
      ),
    ],
    result: 'row:study_workstreams',
    assistant: card(PHASE_UPDATE_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'reorder_study_workstreams',
    label: 'Put a project’s phases in order',
    summary: 'Put a project’s phases in order',
    description:
      'Sets the order of a project’s phases on its timeline. The phases listed come first, in the order given; any left out keep their order after them. Every phase listed must belong to the project. Needs to edit the project. Returns how many phases moved. Sends `study.workstream.updated` for each.',
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      note('p_project_id', 'uuid', 'The project.'),
      note('p_workstream_ids', 'uuid[]', 'The phases, first to last.'),
    ],
    result: 'json',
    assistant: card(PHASE_REORDER_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'delete_study_workstream',
    label: 'Delete a phase',
    summary: 'Delete a phase',
    description:
      'Deletes a phase of a project plan. Its milestones and tasks stay, without a phase. Needs to edit the project. Returns the phase’s id, name, project and `tasksKept`. Sends `study.workstream.deleted`.',
    kind: 'write',
    scope: 'projects:write',
    inputs: [note('p_workstream_id', 'uuid', 'The phase.')],
    result: 'json',
    assistant: card(PHASE_DELETE_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'create_milestone_template',
    label: 'Make a milestone template',
    summary: 'Make a milestone template',
    description: `Saves a plan the workspace can start projects from: phases, and milestones due a number of days after a start date, each with its client visibility and conditions. Names are unique in the workspace. ${WRITER} Returns the template. Sends \`milestone_template.created\`.`,
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      workspace(),
      note('p_name', 'text', 'The template’s name, 1 to 120 characters.'),
      note('p_milestones', 'json', MILESTONES),
      note('p_phases', 'json', PHASES, false),
      note(
        'p_description',
        'text',
        'What the plan is for, at most 2000 characters.',
        false,
        true,
      ),
    ],
    result: 'row:milestone_templates',
    assistant: card(MILESTONE_TEMPLATE_CREATE_TOOL),
    pipeline: {},
    docsPage: DOCS,
    events: [
      {
        name: 'milestone_template.created',
        family: 'administration',
        summary: 'A milestone template was made.',
        producer: { entityType: 'milestone_template', operation: 'create' },
        notes:
          'Payload is the template as stored: id, name, description, phases, milestones and version.',
      },
      {
        name: 'milestone_template.updated',
        family: 'administration',
        summary: 'A milestone template was changed.',
        producer: { entityType: 'milestone_template', operation: 'update' },
      },
      {
        name: 'milestone_template.deleted',
        family: 'administration',
        summary: 'A milestone template was deleted.',
        producer: { entityType: 'milestone_template', operation: 'delete' },
        notes: 'Plans already made from it stay as they are.',
      },
    ],
  },
  {
    name: 'update_milestone_template',
    label: 'Change a milestone template',
    summary: 'Change a milestone template',
    description: `Changes a template’s name, description, phases or milestones. Leave a field out to keep it; an empty description clears it. Phases and milestones are replaced whole, and every milestone’s phase must still be one of the phases. Plans already made from it do not change. ${WRITER} Returns the template. Sends \`milestone_template.updated\`.`,
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      note('p_template_id', 'uuid', 'The template.'),
      note(
        'p_expected_version',
        'int',
        'The template’s `version` as you read it. A change made since is refused instead of overwritten.',
      ),
      note('p_name', 'text', 'The new name.', false, true),
      note('p_description', 'text', 'The new description.', false, true),
      note('p_phases', 'json', PHASES, false, true),
      note('p_milestones', 'json', MILESTONES, false, true),
    ],
    result: 'row:milestone_templates',
    assistant: card(MILESTONE_TEMPLATE_UPDATE_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'delete_milestone_template',
    label: 'Delete a milestone template',
    summary: 'Delete a milestone template',
    description: `Deletes a template. Plans already made from it stay as they are. ${WRITER} Sends \`milestone_template.deleted\`.`,
    kind: 'write',
    scope: 'projects:write',
    inputs: [note('p_template_id', 'uuid', 'The template.')],
    result: 'json',
    assistant: card(MILESTONE_TEMPLATE_DELETE_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'save_project_plan_as_milestone_template',
    label: 'Save a project’s plan as a template',
    summary: 'Save a project’s plan as a milestone template',
    description: `Makes a template from a project’s plan: all its phases in order, and each milestone with the days after the plan’s first milestone, its client visibility and its conditions. Dates, completion, records and evidence are not kept. Needs to see the project. ${WRITER} Returns the template. Sends \`milestone_template.created\`.`,
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      note('p_project_id', 'uuid', 'The project whose plan is saved.'),
      note('p_name', 'text', 'The template’s name, 1 to 120 characters.'),
      note(
        'p_description',
        'text',
        'What the plan is for, at most 2000 characters.',
        false,
        true,
      ),
    ],
    result: 'row:milestone_templates',
    assistant: card(MILESTONE_TEMPLATE_SAVE_PLAN_TOOL),
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'apply_milestone_template',
    label: 'Start a project plan from a template',
    summary: 'Add a milestone template’s plan to a project',
    description:
      'Adds a template’s phases and milestones to a project. A phase the project already has (same name) is reused; the others are added after its phases. Each milestone is due the start date plus its `offsetDays`, not started, shared with the client when the template says so, with its conditions planned. Milestones already in the project stay. Needs to edit the project. Returns the counts of what was added (`phases`, `phasesReused`, `milestones`, `conditions`). Sends `milestone_template.applied`, and `study.task.created` for each milestone.',
    kind: 'write',
    scope: 'projects:write',
    inputs: [
      note('p_project_id', 'uuid', 'The project the plan goes into.'),
      note('p_template_id', 'uuid', 'The template.'),
      note('p_start_date', 'date', 'The day the plan starts (offset 0).'),
    ],
    result: 'json',
    assistant: card(MILESTONE_TEMPLATE_APPLY_TOOL),
    pipeline: {},
    docsPage: DOCS,
    events: [
      {
        name: 'milestone_template.applied',
        family: 'administration',
        summary: 'A milestone template’s plan was added to a project.',
        producer: { entityType: 'milestone_template', operation: 'link' },
        notes:
          'The subject is the template; `projectId` on the envelope is the project. Payload carries `name`, `projectId`, `startDate`, `phasesAdded`, `phasesReused`, `milestones` and `conditions`.',
      },
    ],
  },
])

export const PROJECT_PLANS_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(PROJECT_PLAN_OPERATIONS, 'propose')

export const PROJECT_PLANS_READ_TOOL_NAMES = [
  MILESTONE_TEMPLATE_READ_TOOL,
] as const
