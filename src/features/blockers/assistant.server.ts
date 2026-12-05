import {
  blockersReadDefs,
  isBlockersReadTool,
  runBlockersReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: blockersReadDefs,
  isReadTool: isBlockersReadTool,
  runReadTool: runBlockersReadTool,
})
