import type { ObjectDependency } from '#/lib/object-dependencies'

export function datasetUsers(
  dependencies: ObjectDependency[],
): ObjectDependency[] {
  return dependencies.filter(
    (dependency) => dependency.kind !== 'dataset_version',
  )
}
