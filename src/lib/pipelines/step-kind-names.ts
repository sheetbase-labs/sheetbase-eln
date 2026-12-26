import { NO_CODE_KINDS } from './no-code/forms'

/** Every kind of step, apart from the config so that a name costs only a name. */
export const PIPELINE_STEP_KINDS = [
  ...NO_CODE_KINDS,
  'sql',
  'python',
  'plugin',
  'lakehouse',
  'remote_job',
  'web_call',
  'ask',
  'action',
  'notify',
] as const
