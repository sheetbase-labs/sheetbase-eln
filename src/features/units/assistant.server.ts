import {
  isUnitsReadTool,
  runUnitsReadTool,
  unitsReadDefs,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: unitsReadDefs,
  isReadTool: isUnitsReadTool,
  runReadTool: runUnitsReadTool,
})
