import { readFileSync } from 'node:fs'
import { relative } from 'node:path'

import type { TestSpecification } from 'vitest/node'
import { BaseSequencer } from 'vitest/node'

const UNKNOWN_SECONDS = 2

export function packShards(
  files: readonly string[],
  seconds: (file: string) => number,
  count: number,
): string[][] {
  const ordered = [...files].sort(
    (a, b) => seconds(b) - seconds(a) || (a < b ? -1 : a > b ? 1 : 0),
  )

  const shards: { total: number; files: string[] }[] = Array.from(
    { length: count },
    () => ({ total: 0, files: [] }),
  )

  for (const file of ordered) {
    let lightest = shards[0]

    for (const shard of shards)
      if (shard.total < lightest.total) lightest = shard
    lightest.files.push(file)
    lightest.total += seconds(file)
  }

  return shards.map((shard) => shard.files)
}

export function timedSequencer(timingsFile: string) {
  let timings: Record<string, number> = {}

  try {
    // SAFETY: the file is written only by scripts/update-test-timings.mjs as

    timings = JSON.parse(readFileSync(timingsFile, 'utf8')) as Record<
      string,
      number
    >
  } catch {
    // No timings yet: every file counts the same, which still shards evenly.
  }

  return class TimedSequencer extends BaseSequencer {
    private key(spec: TestSpecification) {
      return relative(this.ctx.config.root, spec.moduleId)
    }

    private seconds = (file: string) => timings[file] ?? UNKNOWN_SECONDS

    override async shard(files: TestSpecification[]) {
      const shard = this.ctx.config.shard

      if (!shard) return files

      const byKey = new Map(files.map((spec) => [this.key(spec), spec]))
      const packed = packShards([...byKey.keys()], this.seconds, shard.count)

      return packed[shard.index - 1].map((file) => byKey.get(file)!)
    }

    override async sort(files: TestSpecification[]) {
      return [...files].sort(
        (a, b) => this.seconds(this.key(b)) - this.seconds(this.key(a)),
      )
    }
  }
}
