import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const STUDY_RESULTS_READ_TOOL = 'sheetbase.study_results.read'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
): OperationInput => ({ ...input(name, type, required), description })

export const STUDY_OPERATIONS = defineOperations([
  {
    name: 'study_results',
    label: 'Read every result of a study',
    summary: 'Every result of a study, by experiment',
    description:
      'Returns `{ total, experiments, rows }`: the results of every experiment in the study, newest first. `experiments` lists each experiment (`experimentId`, `identifier`, `title`, `status`) with its own `total`. Each row is the same as `record_results` returns, plus `experimentId` and `experimentIdentifier` for the experiment it came from. Only experiments and datasets you may see are included. Changes nothing.',
    kind: 'read',
    scope: 'datasets:read',
    inputs: [
      note(
        'p_study_record_id',
        'uuid',
        'The study (a record of kind `study`).',
      ),
      note(
        'p_include_snapshots',
        'bool',
        'Also return the rows kept in dataset snapshots. Default false: live rows only.',
        false,
      ),
      note(
        'p_limit',
        'int',
        'Rows to return, 1 to 1000. Default 500. Each experiment’s `total` still counts every row.',
        false,
      ),
    ],
    result: 'json',
    assistant: {
      tool: STUDY_RESULTS_READ_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'study-results-api.md',
  },
])
