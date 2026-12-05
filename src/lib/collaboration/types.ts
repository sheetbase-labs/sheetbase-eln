export type CollaborationObjectKind = 'record' | 'sheet' | 'dataset'

export type CollaborationRoomId = string & { __brand: 'CollaborationRoomId' }

export interface CollaborationUserMeta {
  id: string
  info: {
    name: string
    avatar?: string
  }
}

export interface PresenceSelection {
  rowKey?: string
  fieldId?: string
  endRowKey?: string
  endFieldId?: string
}

export interface ActiveObjectRef {
  type: CollaborationObjectKind
  id: string
}

export interface CollaborationPresence {
  activeObject?: ActiveObjectRef
  activeBlockId?: string | null
  activeFieldId?: string | null
  selection?: PresenceSelection | null
  mode?: 'viewing' | 'editing'
}
