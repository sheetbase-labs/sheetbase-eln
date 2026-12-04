export type FileObjectStatus = 'active' | 'quarantined' | 'deleted' | 'missing'

export class OversizeError extends Error {
  constructor(
    message: string,
    readonly limit: number,
  ) {
    super(message)
    this.name = 'OversizeError'
  }
}

export class ChecksumMismatchError extends Error {
  constructor(
    message: string,
    readonly expected: string,
    readonly actual: string,
  ) {
    super(message)
    this.name = 'ChecksumMismatchError'
  }
}

export class MissingStorageObjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MissingStorageObjectError'
  }
}

export interface PutResult {
  byteSize: bigint
  checksum: string
}

export interface ObjectStorage {
  putStream: (
    storageKey: string,
    body: ReadableStream<Uint8Array>,
    maxBytes: number,
  ) => Promise<PutResult>

  getStream: (
    storageKey: string,
  ) => Promise<{ stream: ReadableStream<Uint8Array>; byteSize: number }>

  head: (storageKey: string) => Promise<{ byteSize: number } | null>

  delete: (storageKey: string) => Promise<void>
}
