import { config } from 'dotenv'
import { startApiTestStack } from './isolated-stack'
import { afterAll } from 'vitest'

config({ path: ['.env.local', '.env'] })

const stop = await startApiTestStack()
afterAll(stop)
