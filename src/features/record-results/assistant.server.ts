import {
  isRecordResultsReadTool,
  recordResultsReadDefs,
  runRecordResultsReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: recordResultsReadDefs,
  isReadTool: isRecordResultsReadTool,
  runReadTool: runRecordResultsReadTool,
})
