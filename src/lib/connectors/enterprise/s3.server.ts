import { Readable } from 'node:stream'
import { z } from 'zod'
import {
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3'

import { parseS3Config } from './config-validation'
import { serverConnectorRunObservability } from '../observability.server'
import { ConnectorExecutionError, boundedErrorMessage } from './errors'
import {
  ConnectorEndpointError,
  validateConnectorEndpointUrl,
} from './host-policy.server'
import type {
  ConnectorAdapterContext,
  ConnectorImportRequest,
  EnterpriseConnectorAdapter,
} from './adapter'
import { retainExternalBytes } from './retain.server'
import { ingestExternalPayload } from '../tabular-ingestion'
import { registerParser } from '../registry'
import { parseImportText } from '#/lib/import-parse'
import { sha256Hex } from '../digest'
import type { ConnectorWire } from '../types'
import type { ParsedInstrumentPayload } from '../registry'
import type {
  S3ConnectorConfig,
  S3DiscoveryPage,
  S3ObjectDescriptor,
  TestConnectionResult,
} from './types'

export const S3_PARSER_IDENTITY = 'sheetbase.delimited@1'

export { parseS3Config } from './config-validation'

function s3Client(
  source: S3ConnectorConfig,
  secrets: Record<string, string>,
): S3Client {
  return new S3Client({
    region: source.region || 'us-east-1',
    endpoint: source.endpoint,
    forcePathStyle: source.forcePathStyle ?? Boolean(source.endpoint),
    credentials: {
      accessKeyId: secrets['access_key_id'] ?? '',
      secretAccessKey: secrets['secret_access_key'] ?? '',
      sessionToken: secrets['session_token'] || undefined,
    },
    requestHandler: {
      requestTimeout: 30_000,
    },
  })
}

function mapS3Error(cause: unknown, code: string): ConnectorExecutionError {
  const decoded = z
    .object({
      name: z.string().catch(''),
      $metadata: z
        .object({ httpStatusCode: z.coerce.number().catch(0) })
        .catch({ httpStatusCode: 0 }),
    })
    .safeParse(cause)

  const name = decoded.data?.name ?? ''
  const status = decoded.data?.$metadata.httpStatusCode ?? 0

  const message = boundedErrorMessage(cause)

  if (status === 403 || name === 'Forbidden' || /AccessDenied/i.test(message)) {
    return new ConnectorExecutionError(
      'source_forbidden',
      'Access to the source was denied by the object store.',
    )
  }

  if (
    status === 404 ||
    name === 'NotFound' ||
    /404|NoSuchBucket|NoSuchKey/i.test(message)
  ) {
    return new ConnectorExecutionError(
      'source_not_found',
      'The configured bucket or object was not found.',
    )
  }

  if (/InvalidAccessKeyId|SignatureDoesNotMatch|token/i.test(message)) {
    return new ConnectorExecutionError(
      'authentication_failed',
      'The stored credentials were rejected by the object store.',
    )
  }

  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|getaddrinfo/i.test(message)) {
    return new ConnectorExecutionError(
      'connection_failed',
      'The object store could not be reached.',
    )
  }

  if (cause instanceof ConnectorEndpointError) {
    return new ConnectorExecutionError('invalid_destination', cause.message)
  }

  return new ConnectorExecutionError(code, message)
}

function keyUnderPrefix(key: string, prefix?: string): boolean {
  return !prefix || key.startsWith(prefix)
}

export const s3Adapter: EnterpriseConnectorAdapter<S3ConnectorConfig> = {
  id: 's3',
  requiredSecrets: ['access_key_id', 'secret_access_key'],
  optionalSecrets: ['session_token'],

  parseConfig: parseS3Config,

  async testConnection(
    context: ConnectorAdapterContext,
    source: S3ConnectorConfig,
  ): Promise<Pick<TestConnectionResult, 'detail'>> {
    try {
      validateConnectorEndpointUrl(
        source.endpoint ?? `https://${source.bucket}.s3.amazonaws.com`,
      )
      const client = s3Client(source, context.secrets)
      await client.send(new HeadBucketCommand({ Bucket: source.bucket }))

      if (source.prefix) {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: source.bucket,
            Prefix: source.prefix,
            MaxKeys: 1,
          }),
        )

        return {
          detail: {
            bucket: source.bucket,
            prefix: source.prefix,
            prefixPopulated: (page.Contents?.length ?? 0) > 0,
          },
        }
      }

      return { detail: { bucket: source.bucket } }
    } catch (error) {
      throw mapS3Error(error, 'connection_failed')
    }
  },

  async discover(context, source, query): Promise<S3DiscoveryPage> {
    const maxKeys = Math.min(Math.max(Number(query['maxKeys'] ?? 50), 1), 100)

    const continuationToken =
      z.string().safeParse(query['continuationToken']).data || undefined

    try {
      const client = s3Client(source, context.secrets)

      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: source.bucket,
          Prefix: source.prefix,
          MaxKeys: maxKeys,
          ContinuationToken: continuationToken,
        }),
      )

      const objects: S3ObjectDescriptor[] = (page.Contents ?? []).flatMap(
        (object) =>
          object.Key && keyUnderPrefix(object.Key, source.prefix)
            ? [
                {
                  key: object.Key,
                  byteSize: object.Size ?? 0,
                  lastModified: object.LastModified?.toISOString() ?? null,
                  contentType: null,

                  versionId: null,

                  etag: (object.ETag ?? '').replace(/"/g, '') || null,
                },
              ]
            : [],
      )

      return {
        objects,

        continuationToken: page.IsTruncated
          ? (page.NextContinuationToken ?? null)
          : null,
      }
    } catch (error) {
      throw mapS3Error(error, 'discovery_failed')
    }
  },

  async preview(context, source, selector) {
    // A Parquet file keeps its column list at the end, so a cut-off read cannot be parsed.
    const download = await downloadObject(
      context,
      source,
      selector,
      isParquetKey(selectedKey(selector)) ? {} : { previewByteCap: 512 * 1024 },
    )

    return parsePreviewBytes(download, selectedKey(selector))
  },

  async ingest(
    context: ConnectorAdapterContext,
    source: S3ConnectorConfig,
    request: ConnectorImportRequest<ConnectorWire['config']>,
  ) {
    const key = z.string().safeParse(request.source['key']).data ?? ''

    const versionId =
      z.string().safeParse(request.source['versionId']).data ?? ''

    if (!key || !keyUnderPrefix(key, source.prefix)) {
      throw new ConnectorExecutionError(
        'source_not_found',
        'Choose an object under the configured prefix.',
      )
    }

    const projectId = request.projectId ?? ''

    if (!projectId) {
      throw new ConnectorExecutionError(
        'no_target',
        'Choose a project to retain the source object in.',
      )
    }

    let downloaded: S3Download | null = null

    return ingestExternalPayload(context.client, {
      workspaceId: context.workspaceId,
      connectorId: context.connector.id,
      connectorType: 'storage',
      observability: serverConnectorRunObservability,
      parserIdentity: S3_PARSER_IDENTITY,
      sheetName: key,
      selectorSource: {
        kind: 's3_object',
        bucket: source.bucket,
        key,
        versionId: versionId || null,
      },
      resolveContent: async (log) => {
        await log('source', `Downloading ${key} from ${source.bucket}.`)

        const download = await downloadObject(
          context,
          source,
          request.source,
          {},
        )

        downloaded = download
        const checksum = await sha256Hex(download.bytes)

        return {
          parse: () => parseDownload(download, key),
          parseErrorCode: 'parse_failed',
          source: {
            kind: 's3_object',
            bucket: source.bucket,
            key,
            versionId: download.versionId ?? (versionId || null),
            etag: download.etag,
            lastModified: download.lastModified,
            contentSha256: checksum,
          },
          contentSha256: checksum,
          byteSize: download.bytes.byteLength,
        }
      },
      retain: async (log, contentSha256) => {
        const download = downloaded

        if (!download) {
          throw new ConnectorExecutionError(
            'download_failed',
            'The source object was not read before retention.',
          )
        }

        const retained = await retainExternalBytes({
          workspaceId: context.workspaceId,
          projectId,
          fileName: key.split('/').pop() || key,
          mediaType: download.contentType ?? 'application/octet-stream',
          bytes: download.bytes,
          rpc: (name, args) => context.client.rpc(name, args),
          readFileObject: context.readFileObject,
        })

        void log
        void contentSha256

        return {
          fileRecordId: retained.fileRecordId,
          checksum: retained.checksum,
          byteSize: retained.byteSize,
        }
      },
      target: request.target,
      mappings: request.mappings,
      resultKind: 's3_import',
      metadataResultKey: 'contentMetadata',
      nameResultKey: 'sheetName',
    }).then((result) => ({
      runId: result.runId,
      attempt: result.attempt,
      alreadyCompleted: result.alreadyCompleted,
      rowCount: result.rowCount,
      datasetId: result.datasetId,
      datasetRevision: result.datasetRevision,
    }))
  },
}

interface S3Download {
  bytes: Uint8Array
  text: string
  contentType: string | null
  etag: string | null
  versionId: string | null
  lastModified: string | null
}

export async function readBoundedBytes(
  body: AsyncIterable<Uint8Array> & { destroy?: () => void },
  cap: number,
  what: string,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for await (const chunk of body) {
      total += chunk.byteLength

      if (total > cap) {
        throw new ConnectorExecutionError(
          'row_limit_exceeded',
          `The source object exceeds the ${cap}-byte ${what} cap; the read was stopped at the cap.`,
        )
      }

      chunks.push(chunk)
    }
  } finally {
    body.destroy?.()
  }

  const bytes = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  return bytes
}

async function downloadObject(
  context: ConnectorAdapterContext,
  source: S3ConnectorConfig,
  selector: ConnectorWire['config'],
  options: { previewByteCap: number } | { previewByteCap?: undefined },
): Promise<S3Download> {
  const key = z.string().safeParse(selector['key']).data ?? ''

  if (!key || key.includes('..')) {
    throw new ConnectorExecutionError(
      'source_not_found',
      'Choose a valid object key.',
    )
  }

  if (!keyUnderPrefix(key, source.prefix)) {
    throw new ConnectorExecutionError(
      'source_forbidden',
      'The object is outside the configured prefix.',
    )
  }

  const versionId = z.string().safeParse(selector['versionId']).data

  const cap = options.previewByteCap ?? context.limits.maxObjectBytes
  const what = options.previewByteCap ? 'preview' : 'import'

  try {
    const client = s3Client(source, context.secrets)

    const response = await client.send(
      new GetObjectCommand({
        Bucket: source.bucket,
        Key: key,
        VersionId: versionId,
      }),
    )

    if (!response.Body) {
      throw new ConnectorExecutionError(
        'download_failed',
        'The object bytes could not be read.',
      )
    }

    if (response.ContentLength !== undefined && response.ContentLength > cap) {
      throw new ConnectorExecutionError(
        'row_limit_exceeded',
        `The source object is ${response.ContentLength} bytes and exceeds the ${cap}-byte ${what} cap.`,
      )
    }

    if (!(response.Body instanceof Readable)) {
      throw new ConnectorExecutionError(
        'download_failed',
        'The object bytes could not be read.',
      )
    }

    const bytes = await readBoundedBytes(response.Body, cap, what)

    return {
      bytes,
      text: new TextDecoder().decode(bytes),
      contentType: response.ContentType ?? null,
      etag: (response.ETag ?? '').replace(/"/g, '') || null,
      versionId: response.VersionId ?? null,
      lastModified: response.LastModified?.toISOString() ?? null,
    }
  } catch (error) {
    if (error instanceof ConnectorExecutionError) throw error
    throw mapS3Error(error, 'download_failed')
  }
}

function selectedKey(
  selector: Record<string, z.core.util.JSONType>,
): string | undefined {
  return z.string().optional().catch(undefined).parse(selector['key'])
}

function isParquetKey(key: string | undefined): boolean {
  return key !== undefined && /\.(parquet|pq)$/i.test(key)
}

/** A Parquet object is read by its columns; anything else is delimited text. */
async function parseDownload(
  download: S3Download,
  key: string,
): Promise<ParsedInstrumentPayload> {
  if (!isParquetKey(key)) return parseObjectText(download.text)

  const [{ readParquetSheet }, { IMPORT_LIMITS }] = await Promise.all([
    import('#/lib/import/parquet'),
    import('#/lib/import-parse'),
  ])

  const read = await readParquetSheet(
    download.bytes,
    { rows: IMPORT_LIMITS.rows },
    (message) => new ConnectorExecutionError('row_limit_exceeded', message),
  )

  const sheet = read.sheets.at(0)

  if (!sheet)
    throw new ConnectorExecutionError('no_rows', 'The file has no columns.')

  return {
    headers: sheet.headers,
    rows: sheet.rows,
    metadata: { format: 'parquet' },
    warnings: [],
  }
}

export async function parsePreviewBytes(download: S3Download, key?: string) {
  const parsed = isParquetKey(key)
    ? await parseDownload(download, String(key))
    : parseObjectText(download.text)

  return {
    columns: parsed.headers,
    rows: parsed.rows.slice(0, 100),
    truncated: parsed.rows.length > 100,
    metadata: parsed.metadata,
  }
}

export function parseObjectText(text: string): ParsedInstrumentPayload {
  try {
    const preview = parseImportText(text, { header: true })
    const sheet = preview.sheets[0]

    return {
      headers: sheet.headers,
      rows: sheet.rows,
      metadata: { format: preview.format },
      warnings: [],
    }
  } catch (error) {
    if (error instanceof Error && /Import exceeds/.test(error.message)) {
      throw new ConnectorExecutionError(
        'row_limit_exceeded',
        'The source object has more rows than one import takes. Filter it to the rows you need first and import that.',
      )
    }

    throw error
  }
}

registerParser({
  parserId: 'sheetbase.delimited',
  version: 1,
  label: 'Delimited text (CSV/TSV)',
  parse: (text) => parseObjectText(text),
})
