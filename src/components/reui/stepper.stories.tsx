import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from '#/components/reui/stepper'

const STEPS = ['Upload', 'Map columns', 'Review and import']

function Row({ active }: { active: number }) {
  return (
    <Stepper value={active} className="max-w-xl">
      <StepperNav>
        {STEPS.map((label, index) => {
          const step = index + 1

          return (
            <StepperItem
              key={label}
              step={step}
              completed={step < active}
              className="min-w-0"
            >
              {/* `min-w-0` on the trigger, not only on the item: the button is
                  the flex child that holds the label, and without it the label
                  keeps its min-content width and the next step's indicator
                  overlaps it — measured at 1200px and 390px. */}
              <StepperTrigger className="min-w-0">
                <StepperIndicator>{step}</StepperIndicator>
                <StepperTitle className="truncate">{label}</StepperTitle>
              </StepperTrigger>
              {index < STEPS.length - 1 ? <StepperSeparator /> : null}
            </StepperItem>
          )
        })}
      </StepperNav>
    </Stepper>
  )
}

const meta = {
  title: 'ReUI/Stepper',
  component: Stepper,
  tags: ['autodocs'],
} satisfies Meta<typeof Stepper>

export default meta

type Story = StoryObj<typeof meta>

export const InProgress: Story = { render: () => <Row active={2} /> }

export const Completed: Story = { render: () => <Row active={4} /> }
