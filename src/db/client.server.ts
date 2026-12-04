import { drizzle } from 'drizzle-orm/node-postgres'

import { env } from '#/env.server'

import { getPool } from './pool.server'
import * as schema from './schema'

export const db = drizzle({ client: getPool(env.DATABASE_URL), schema })
