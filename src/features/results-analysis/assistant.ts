import { isAnalysisAction } from '#/lib/results-analysis'
import type {
  AnalysisAction,
  AnalysisProposeToolName,
} from '#/lib/results-analysis'
import { defineAssistant } from '../define'

export const assistant = defineAssistant<
  AnalysisAction,
  AnalysisProposeToolName
>()({
  isAction: isAnalysisAction,
  async run(client, action) {
    const { runAnalysisAction } = await import('#/lib/results-analysis-run')

    return runAnalysisAction(client, action)
  },
  cardWords: {
    'analysis.add_to_notebook': 'features.resultsAnalysis.cards.addToNotebook',
    'analysis.add_saved': 'features.resultsAnalysis.cards.addSaved',
  },
})
