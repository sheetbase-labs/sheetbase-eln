import { notebookTemplateConfigurationSchema } from './notebook-template'
import type { NotebookTemplateConfiguration } from './notebook-template'
import {
  createNotebookTemplate,
  fetchNotebookTemplates,
  notebookTemplateDataClient,
  publishNotebookTemplateVersion,
} from './notebook-template-data'
import type { DataClient } from './data-client'

export const STARTER_TEMPLATE_KEYS = [
  'general_experiment',
  'cell_culture',
  'pcr_run',
  'plate_assay',
  'solution_prep',
] as const

export type StarterTemplateKey = (typeof STARTER_TEMPLATE_KEYS)[number]

interface StarterSection {
  heading: string
  text: string
}

interface StarterTemplate {
  name: string
  description: string
  sections: StarterSection[]
  checklist: { title: string; items: string[] }
}

/**
 * Starter templates are plain notebooks: headings with a line of guidance and
 * a checklist. They use no sheet definitions, so any lab can start from them
 * and change every part.
 */
export const STARTER_TEMPLATES: Record<StarterTemplateKey, StarterTemplate> = {
  general_experiment: {
    name: 'General experiment',
    description: 'Objective, method, observations and conclusion.',
    sections: [
      { heading: 'Objective', text: 'What are you testing, and why?' },
      { heading: 'Method', text: 'What you did, step by step.' },
      { heading: 'Observations', text: 'What you saw, with the numbers.' },
      { heading: 'Conclusion', text: 'What it shows and what comes next.' },
    ],
    checklist: {
      title: 'Before you start',
      items: ['Materials and samples ready', 'Equipment booked and checked'],
    },
  },
  cell_culture: {
    name: 'Cell culture passage',
    description: 'Passage or feed a cell line and record its health.',
    sections: [
      { heading: 'Cell line', text: 'Line, passage number and vial source.' },
      { heading: 'Medium and reagents', text: 'Medium, supplements, lots.' },
      { heading: 'Counts', text: 'Viability, density and seeding density.' },
      {
        heading: 'Observations',
        text: 'Morphology, confluence, anything odd.',
      },
    ],
    checklist: {
      title: 'Passage steps',
      items: [
        'Check for contamination under the microscope',
        'Detach and count the cells',
        'Seed new flasks and label them',
        'Return to the incubator',
      ],
    },
  },
  pcr_run: {
    name: 'PCR or qPCR run',
    description: 'Set up a reaction, run it and note the result.',
    sections: [
      { heading: 'Targets and primers', text: 'Gene, primer set and lot.' },
      { heading: 'Reaction mix', text: 'Volumes per reaction and master mix.' },
      { heading: 'Cycling program', text: 'Temperatures, times and cycles.' },
      { heading: 'Results', text: 'Ct values, bands or melt curves.' },
    ],
    checklist: {
      title: 'Run checks',
      items: [
        'No-template control included',
        'Positive control included',
        'Plate or tubes labelled',
      ],
    },
  },
  plate_assay: {
    name: 'Plate assay',
    description: 'A plate-based readout such as an ELISA or viability assay.',
    sections: [
      { heading: 'Assay', text: 'What the assay measures and the kit lot.' },
      { heading: 'Plate layout', text: 'Samples, standards and controls.' },
      {
        heading: 'Procedure',
        text: 'Incubations, washes and reader settings.',
      },
      { heading: 'Analysis', text: 'Curve fit, QC and the final values.' },
    ],
    checklist: {
      title: 'Plate checks',
      items: [
        'Standards prepared fresh',
        'Blanks and controls on the plate',
        'Reader file saved',
      ],
    },
  },
  solution_prep: {
    name: 'Buffer or solution prep',
    description: 'Make a buffer or reagent and label it.',
    sections: [
      { heading: 'Recipe', text: 'Components, amounts and final volume.' },
      { heading: 'Preparation', text: 'Order of mixing, pH and filtering.' },
      { heading: 'Storage', text: 'Label, location and expiry date.' },
    ],
    checklist: {
      title: 'Before storing',
      items: ['pH checked', 'Bottle labelled with date and initials'],
    },
  },
}

function richText(heading: string, text: string) {
  return {
    doc: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: heading }],
        },
        ...(text
          ? [{ type: 'paragraph', content: [{ type: 'text', text }] }]
          : []),
      ],
    },
  }
}

export function starterTemplateKey(key: StarterTemplateKey): string {
  return `starter_${key}`
}

export function starterTemplateConfiguration(
  key: StarterTemplateKey,
): NotebookTemplateConfiguration {
  const template = STARTER_TEMPLATES[key]

  const placements = [
    {
      id: crypto.randomUUID(),
      kind: 'narrative' as const,
      blockType: 'rich_text' as const,
      payload: richText(template.checklist.title, ''),
    },
    {
      id: crypto.randomUUID(),
      kind: 'narrative' as const,
      blockType: 'checklist' as const,
      payload: {
        items: template.checklist.items.map((text) => ({
          text,
          checked: false,
        })),
      },
    },
    ...template.sections.map((section) => ({
      id: crypto.randomUUID(),
      kind: 'narrative' as const,
      blockType: 'rich_text' as const,
      payload: richText(section.heading, section.text),
    })),
  ].map((placement, index) => ({ ...placement, order: index + 1 }))

  return notebookTemplateConfigurationSchema.parse({
    formatVersion: 1,
    parameters: [],
    placements,
  })
}

/**
 * Creates and publishes the chosen starter templates. A template the lab
 * already has (same key) is left alone, so running this twice adds nothing.
 */
export async function installStarterTemplates(
  workspaceId: string,
  keys: readonly StarterTemplateKey[],
  client: DataClient = notebookTemplateDataClient,
): Promise<string[]> {
  if (keys.length === 0) return []

  const existing = new Set(
    (await fetchNotebookTemplates(client, { limit: 500 })).map(
      (template) => template.key,
    ),
  )

  const missing = keys.filter((key) => !existing.has(starterTemplateKey(key)))

  return Promise.all(
    missing.map(async (key) => {
      const template = STARTER_TEMPLATES[key]

      const created = await createNotebookTemplate(
        {
          workspaceId,
          key: starterTemplateKey(key),
          name: template.name,
          description: template.description,
          configuration: starterTemplateConfiguration(key),
        },
        client,
      )

      await publishNotebookTemplateVersion(
        created.version.id,
        created.version.revision,
        'Starter template',
        client,
      )

      return created.template.id
    }),
  )
}
