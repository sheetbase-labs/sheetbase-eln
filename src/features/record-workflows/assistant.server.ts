/** Record workflows for the model: it answers in the reply and changes nothing. */
import {
  isRecordWorkflowReadTool,
  recordWorkflowReadDefs,
  runRecordWorkflowReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: recordWorkflowReadDefs,
  isReadTool: isRecordWorkflowReadTool,
  runReadTool: runRecordWorkflowReadTool,
})
