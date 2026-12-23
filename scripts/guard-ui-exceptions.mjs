#!/usr/bin/env node
// Editor hook (PreToolUse): an agent may not add itself to the UI exceptions
// list. Exceptions are the person's call; CI also refuses a PR that adds one
// without the ui-exception label.
import { readFileSync } from 'node:fs'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const tool = input.tool_input ?? {}
const target = `${tool.file_path ?? ''} ${tool.path ?? ''} ${tool.command ?? ''}`

const WRITES =
  /(sed\s+-i|>|\btee\b|\bmv\b|\bcp\b|python|node\s+-e|\bperl\b|truncate|\brm\b|jq\b.*>)/

const touchesList = /ui-exceptions\.json/.test(target)
const isWrite = tool.command === undefined || WRITES.test(tool.command)

if (touchesList && isWrite) {
  console.error(
    'src/lib/ui-exceptions.json is the person’s list. Use the shared piece the check named (docs/ui-components.md), or extend it. If it truly cannot do the job, stop and ask the person to add the exception.',
  )
  process.exit(2)
}
