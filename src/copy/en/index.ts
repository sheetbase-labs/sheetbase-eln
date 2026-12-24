import { account } from './account'
import { agentRequests, agents } from './agents'
import { automation } from './automation'
import { backgroundTasks } from './background-tasks'
import { calculators } from './calculators'
import { calendarFeed } from './calendar-feed'
import { common } from './common'
import { contracts } from './contracts'
import { data } from './data'
import { folders } from './folders'
import { studies } from './studies'
import { plugins } from './plugins'
import { library } from './library'
import { moveIn } from './move-in'
import { notebook } from './notebook'
import { openData } from './open-data'
import { people } from './people'
import { planner } from './planner'
import { plates } from './plates'
import { projects } from './projects'
import { pwa } from './pwa'
import { quality } from './quality'
import { registry } from './registry'
import { requests } from './requests'
import { safety } from './safety'
import { sequences } from './sequences'
import { shipments } from './shipments'
import { settings } from './settings'
import { spend } from './spend'
import { featureCopy } from '../../features/copy.gen'

export const en = {
  common,

  features: featureCopy,
  account,
  agents,
  agentRequests,
  automation,
  backgroundTasks,
  planner,
  plugins,
  people,
  calculators,
  calendarFeed,
  notebook,
  openData,
  data,
  folders,
  studies,
  library,
  settings,
  moveIn,
  projects,
  registry,
  quality,
  contracts,
  requests,
  shipments,
  plates,
  sequences,
  safety,
  spend,
  pwa,
} as const
