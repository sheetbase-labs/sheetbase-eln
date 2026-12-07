import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import {
  PhasesDialog,
  SaveAsTemplateDialog,
} from '#/components/projects/milestone-plan-dialogs'
import type { PhaseItem } from '#/components/projects/milestone-plan-dialogs'

const START: PhaseItem[] = [
  { id: 'upstream', name: 'Upstream', milestoneCount: 3 },
  { id: 'downstream', name: 'Downstream', milestoneCount: 2 },
  { id: 'release', name: 'Release', milestoneCount: 0 },
]

function Phases() {
  const [phases, setPhases] = useState(START)

  return (
    <PhasesDialog
      phases={phases}
      busy={false}
      onClose={() => undefined}
      onAdd={(name) =>
        setPhases((current) => [
          ...current,
          { id: name.toLowerCase(), name, milestoneCount: 0 },
        ])
      }
      onRename={(id, name) =>
        setPhases((current) =>
          current.map((phase) =>
            phase.id === id ? { ...phase, name } : phase,
          ),
        )
      }
      onMove={(id, direction) =>
        setPhases((current) => {
          const next = current.slice()
          const index = next.findIndex((phase) => phase.id === id)
          const moved = next.splice(index, 1)

          next.splice(index + direction, 0, ...moved)

          return next
        })
      }
      onDelete={(id) =>
        setPhases((current) => current.filter((phase) => phase.id !== id))
      }
    />
  )
}

const meta = {
  title: 'Projects/Milestone plan dialogs',
  component: Phases,
} satisfies Meta<typeof Phases>

export default meta

type Story = StoryObj<typeof meta>

export const EditPhases: Story = {}

export const SaveAsTemplate: Story = {
  render: () => (
    <SaveAsTemplateDialog
      defaultName="AAV9 process transfer plan"
      milestoneCount={9}
      phaseCount={5}
      busy={false}
      onClose={() => undefined}
      onSubmit={() => undefined}
    />
  ),
}
