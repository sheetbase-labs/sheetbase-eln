import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { parse } from '#/lib/assistant-upkeep.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

import { ELN_IMPORT_TOOL, elnImportSchema } from './cards'
import type { ElnImportAction } from './cards'
import type { FeatureProposalOutcome, ToolArguments } from '../define.server'

export function isElnImportProposalTool(name: string): boolean {
  return name === ELN_IMPORT_TOOL
}

export function elnImportProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      ELN_IMPORT_TOOL,
      'Propose importing notebooks from another ELN into a project. The person first uploads the .eln archive (eLabFTW, RSpace, Chemotion and others export it) as a file in the project. Every experiment arrives as a draft with its text, tags and attached files; signatures and audit history are not carried over. Use it when the person asks to move, import or bring in notebooks from another ELN. The person sees a card and presses a button to import; nothing changes until they do.',
      elnImportSchema,
    ),
  ]
}

interface ProjectRow {
  id: string
  key: string
  title: string
}

interface FileRow {
  id: string
  identifier: string
  title: string
}

const norm = (text: string) => text.trim().toLowerCase()

export async function buildElnImportProposal(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  if (name !== ELN_IMPORT_TOOL) return { ok: false, message: 'Unknown tool.' }
  const parsed = parse(elnImportSchema, args)

  if (!parsed.ok) return { ok: false, message: parsed.message }
  const input = parsed.data

  try {
    const projects = await context.client.list<ProjectRow>(
      'projects',
      `?or=(key.ilike.${likeValue(input.project)},title.ilike.${likeValue(input.project)})&select=id,key,title&order=updated_at.desc&limit=5`,
    )

    const wantedProject = norm(input.project)

    const project =
      projects.find(
        (p) => norm(p.key) === wantedProject || norm(p.title) === wantedProject,
      ) ?? (projects.length === 1 ? projects[0] : undefined)

    if (!project)
      return {
        ok: false,
        message:
          projects.length === 0
            ? `No project matches "${input.project}".`
            : `More than one project matches "${input.project}": ${projects.map((p) => `${p.key} ${p.title}`).join(', ')}. Ask which one.`,
      }

    const files = await context.client.list<FileRow>(
      'records',
      `?kind=eq.file&or=(identifier.ilike.${likeValue(input.file)},title.ilike.${likeValue(input.file)})&select=id,identifier,title&order=updated_at.desc&limit=5`,
    )

    const wantedFile = norm(input.file)

    const file =
      files.find(
        (f) =>
          norm(f.identifier) === wantedFile || norm(f.title) === wantedFile,
      ) ?? (files.length === 1 ? files[0] : undefined)

    if (!file)
      return {
        ok: false,
        message:
          files.length === 0
            ? `No uploaded file matches "${input.file}". Ask the person to upload the .eln archive as a file in the project first.`
            : `More than one file matches "${input.file}": ${files.map((f) => `${f.identifier} ${f.title}`).join(', ')}. Ask which one.`,
      }

    const action: ElnImportAction = {
      kind: 'eln.import',
      projectId: project.id,
      fileRecordId: file.id,
    }

    return {
      ok: true,
      proposal: {
        tool: ELN_IMPORT_TOOL,
        title: input.title,
        summary: input.summary,
        target: `${project.key} ${project.title}`,
        deepLink: `/projects/${project.id}`,
        changes: [
          {
            label: 'Archive',
            before: null,
            after: `${file.identifier} ${file.title}`,
          },
          {
            label: 'Brings in',
            before: null,
            after: 'Draft experiments with text, tags and attached files',
          },
          {
            label: 'Left behind',
            before: null,
            after: 'Signatures and audit history',
          },
        ],
        action,
      },
    }
  } catch {
    return { ok: false, message: 'Could not look up the project or file.' }
  }
}
