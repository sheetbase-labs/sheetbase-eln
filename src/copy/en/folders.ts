export const folders = {
  moveTo: {
    menu: 'Move to folder…',
    title: 'Move “{name}” to a folder',
    moved: '“{name}” moved to {dest}',
    failed: 'Couldn’t move it to the folder.',
    noFolders: 'There are no folders yet. Add one on the project’s Files tab.',
    where: 'In {folder}',
    inFolder: 'In folder',
  },
  filed: {
    title: 'Datasets, sheets and pipelines',
    columns: { name: 'Name', kind: 'Kind', folder: 'Folder' },
    kinds: {
      sheet_instance: 'Sheet',
      dataset: 'Dataset',
      analysis_view: 'Analysis',
      pipeline_definition: 'Pipeline',
    },
    empty: 'No datasets, sheets or pipelines here yet.',
  },
} as const
