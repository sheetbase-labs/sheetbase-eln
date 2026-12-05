export interface Destination {
  id: string
  key: string
  description: string | null
  status: string
}

export const destinationName = (d: Destination) =>
  d.description?.trim() || d.key
