import {
  isMeasurementResultsReadTool,
  measurementResultsReadDefs,
  runMeasurementResultsReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: measurementResultsReadDefs,
  isReadTool: isMeasurementResultsReadTool,
  runReadTool: runMeasurementResultsReadTool,
})
