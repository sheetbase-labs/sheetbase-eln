import { isPlateExperimentAction } from '#/lib/plate-experiment'
import type {
  PlateExperimentAction,
  PlateExperimentProposeToolName,
} from '#/lib/plate-experiment'
import { defineAssistant } from '../define'

export const assistant = defineAssistant<
  PlateExperimentAction,
  PlateExperimentProposeToolName
>()({
  isAction: isPlateExperimentAction,
  async run(client, action) {
    const { runPlateExperimentAction } =
      await import('#/lib/plate-experiment-action')

    return runPlateExperimentAction(client, action)
  },
  cardWords: {
    'plate.add_to_experiment': 'features.plateRuns.cards.addToExperiment',
    'plate.remember_setup': 'features.plateRuns.cards.rememberSetup',
    'plate.publish_measurements':
      'features.plateRuns.cards.publishMeasurements',
  },
})
