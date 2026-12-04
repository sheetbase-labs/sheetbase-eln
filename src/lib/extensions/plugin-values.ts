import { z } from 'zod'

const valueBagSchema = z.record(z.string(), z.unknown())

export type PluginValueBag = z.infer<typeof valueBagSchema>

export type PluginRowBag = PluginValueBag
