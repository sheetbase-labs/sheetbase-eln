/** The record board for the model: it answers in the reply and changes nothing. */
import { defineAssistantServer } from '../define.server'
import {
  isRecordBoardReadTool,
  recordBoardReadDefs,
  runRecordBoardReadTool,
} from './reads.server'

export const assistantServer = defineAssistantServer({
  readDefs: recordBoardReadDefs,
  isReadTool: isRecordBoardReadTool,
  runReadTool: runRecordBoardReadTool,
})
