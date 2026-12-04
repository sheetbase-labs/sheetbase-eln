import type { ObjectDependency } from '#/lib/object-dependencies'

export interface VersionRecordCount {
  versionId: string
  version: number

  recordCount: number
}

export interface ModelFieldImpact {
  recordsOnEachVersion: VersionRecordCount[]

  migratableRecords: number

  templates: number

  sheets: number
}

export function buildModelFieldImpact(
  versions: { id: string; version: number }[],
  usage: {
    version_id: string
    record_count: number
    migratable_record_count?: number
  }[],
  dependencies: ObjectDependency[],
): ModelFieldImpact {
  const recordsOnEachVersion = [...versions]
    .sort((a, b) => b.version - a.version)
    .map((version) => ({
      versionId: version.id,
      version: version.version,
      recordCount:
        usage.find((row) => row.version_id === version.id)?.record_count ?? 0,
    }))

  const migratableRecords = recordsOnEachVersion
    .slice(1)
    .reduce(
      (total, row) =>
        total +
        (usage.find((item) => item.version_id === row.versionId)
          ?.migratable_record_count ?? 0),
      0,
    )

  return {
    recordsOnEachVersion,
    migratableRecords,
    templates: dependencies.filter(
      (item) => item.kind === 'notebook_template_version',
    ).length,
    sheets: dependencies.filter(
      (item) =>
        item.kind === 'sheet_definition_version' ||
        item.kind === 'sheet_instance',
    ).length,
  }
}
