import {
  isReviewMovedReadTool,
  reviewMovedReadDefs,
  runReviewMovedReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: reviewMovedReadDefs,
  isReadTool: isReviewMovedReadTool,
  runReadTool: runReviewMovedReadTool,
})
