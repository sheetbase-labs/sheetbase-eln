import { createHash } from 'node:crypto'
import { z } from 'zod'

import {
  allowPrivateHosts,
  isCloudMetadataHost,
  isPrivateHostname,
  safeOutboundFetch,
} from '#/lib/connectors/enterprise/host-policy.server'

import type { PublicationLicense } from './licenses'

export type RepositoryKind = 'zenodo' | 'invenio' | 'figshare' | 'dataverse'

export const REPOSITORY_KINDS: Array<{
  kind: RepositoryKind
  name: string
  defaultUrl: string | null
  collectionLabel: string | null
}> = [
  {
    kind: 'zenodo',
    name: 'Zenodo',
    defaultUrl: 'https://zenodo.org',
    collectionLabel: null,
  },
  {
    kind: 'invenio',
    name: 'InvenioRDM',
    defaultUrl: null,
    collectionLabel: null,
  },
  {
    kind: 'figshare',
    name: 'Figshare',
    defaultUrl: 'https://api.figshare.com/v2',
    collectionLabel: 'Category ids',
  },
  {
    kind: 'dataverse',
    name: 'Dataverse',
    defaultUrl: null,
    collectionLabel: 'Collection alias',
  },
]

export class RepositoryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'RepositoryError'
  }
}

export interface RepositoryTarget {
  kind: RepositoryKind
  baseUrl: string
  collection: string | null
  token: string
}

export interface DepositMeta {
  title: string
  description: string
  creators: Array<{ name: string }>
  license: PublicationLicense
  keywords: string[]

  publicationDate: string
  contactEmail: string | null
  publisher: string
}

export interface DepositPackage {
  name: string
  bytes: Uint8Array
}

export interface RepositoryDraft {
  remoteId: string
  draftUrl: string
  doi: string | null
}

export interface RepositoryRecord {
  doi: string
  recordUrl: string
}

export type RepoFetch = (
  url: string,
  init?: {
    method?: string
    headers?: Record<string, string>
    body?: string | Uint8Array | FormData
  },
) => Promise<{
  ok: boolean
  status: number

  json: () => Promise<z.core.util.JSONType>
  text: () => Promise<string>
}>

export interface RepositoryDeps {
  fetch?: RepoFetch
}

type Json = Record<string, z.core.util.JSONType>

const jsonResponseSchema = z.record(z.string(), z.json())

const repositoryString = z.string().min(1)

const nativeFetch: RepoFetch = (url, init) => {
  assertRepositoryUrl(url)

  return safeOutboundFetch(url, {
    ...init,
    requireHttps: true,
    allowPrivate: allowPrivateHosts(),
    enforceAllowlist: false,
  })
}

const joinUrl = (base: string, path: string) =>
  `${base.replace(/\/+$/, '')}${path.startsWith('/') ? '' : '/'}${path}`

export function assertRepositoryUrl(url: string): void {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    throw new RepositoryError('That repository address is not a web address.')
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')

  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    isCloudMetadataHost(host) ||
    (!allowPrivateHosts() && isPrivateHostname(host))
  ) {
    throw new RepositoryError('That repository address is not allowed.')
  }
}

const upstreamMessage = (detail: z.core.util.JSONType | undefined): string => {
  const parsed = z.string().safeParse(detail)

  if (!parsed.success) return ''

  let clean = ''

  for (let i = 0; i < parsed.data.length; i++) {
    const code = parsed.data.charCodeAt(i)

    if (code >= 32 && code !== 127) clean += parsed.data.charAt(i)
  }

  return clean.slice(0, 200)
}

async function call(
  deps: RepositoryDeps,
  url: string,
  init: Parameters<RepoFetch>[1],
  what: string,
): Promise<Json> {
  const fetcher: RepoFetch = deps.fetch ?? nativeFetch

  const res = await fetcher(url, init)
  const raw = await res.text()
  let body: Json = {}

  try {
    body = jsonResponseSchema.parse(raw ? JSON.parse(raw) : {})
  } catch {
    // Non-JSON bodies are never echoed back to callers.
  }

  if (!res.ok) {
    const text = upstreamMessage(body.message)

    throw new RepositoryError(
      `${what} failed (${res.status})${text ? `: ${text}` : ''}`,
      res.status,
    )
  }

  return body
}

const jsonField = (
  value: z.core.util.JSONType | undefined,
  key: string,
): z.core.util.JSONType | undefined => {
  const parsed = jsonResponseSchema.safeParse(value)

  return parsed.success ? parsed.data[key] : undefined
}

const asString = (v: z.core.util.JSONType | undefined): string | null =>
  repositoryString.safeParse(v).data ?? null

const bearer = (token: string) => ({
  authorization: `Bearer ${token}`,
})

async function zenodoDraft(
  target: RepositoryTarget,
  meta: DepositMeta,
  pkg: DepositPackage,
  deps: RepositoryDeps,
): Promise<RepositoryDraft> {
  const headers = {
    ...bearer(target.token),
    'content-type': 'application/json',
  }

  const created = await call(
    deps,
    joinUrl(target.baseUrl, '/api/deposit/depositions'),
    { method: 'POST', headers, body: '{}' },
    'Creating the Zenodo deposit',
  )

  const createdId = z.union([z.string(), z.number()]).safeParse(created.id).data
  const id = createdId === undefined ? '' : String(createdId)
  const bucket = asString(jsonField(jsonField(created, 'links'), 'bucket'))

  if (!id || !bucket)
    throw new RepositoryError('Zenodo did not return a deposit to upload to.')
  await call(
    deps,
    joinUrl(bucket, encodeURIComponent(pkg.name)),
    {
      method: 'PUT',
      headers: {
        ...bearer(target.token),
        'content-type': 'application/octet-stream',
      },
      body: pkg.bytes,
    },
    'Uploading the package to Zenodo',
  )

  const updated = await call(
    deps,
    joinUrl(target.baseUrl, `/api/deposit/depositions/${id}`),
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        metadata: {
          title: meta.title,
          upload_type: 'dataset',
          description: meta.description,
          creators: meta.creators.map((c) => ({ name: c.name })),
          license: meta.license.id,
          keywords: meta.keywords,
          access_right: 'open',
          publication_date: meta.publicationDate,
        },
      }),
    },
    'Describing the Zenodo deposit',
  )

  const doi = asString(
    jsonField(
      jsonField(jsonField(updated, 'metadata'), 'prereserve_doi'),
      'doi',
    ),
  )

  return {
    remoteId: id,
    draftUrl:
      asString(jsonField(jsonField(updated, 'links'), 'html')) ??
      joinUrl(target.baseUrl, `/deposit/${id}`),
    doi,
  }
}

async function zenodoPublish(
  target: RepositoryTarget,
  remoteId: string,
  deps: RepositoryDeps,
): Promise<RepositoryRecord> {
  const done = await call(
    deps,
    joinUrl(
      target.baseUrl,
      `/api/deposit/depositions/${remoteId}/actions/publish`,
    ),
    { method: 'POST', headers: bearer(target.token) },
    'Publishing on Zenodo',
  )

  const doi =
    asString(done.doi) ??
    asString(jsonField(jsonField(done, 'metadata'), 'doi'))

  if (!doi)
    throw new RepositoryError('Zenodo published the record but gave no DOI.')

  return {
    doi,
    recordUrl:
      asString(jsonField(jsonField(done, 'links'), 'record_html')) ??
      asString(jsonField(jsonField(done, 'links'), 'html')) ??
      `https://doi.org/${doi}`,
  }
}

function personName(name: string) {
  const comma = name.indexOf(',')

  if (comma > 0) {
    return {
      family_name: name.slice(0, comma).trim(),
      given_name: name.slice(comma + 1).trim(),
    }
  }

  const parts = name.trim().split(/\s+/)

  return {
    family_name: parts.at(-1) ?? name,
    given_name: parts.slice(0, -1).join(' '),
  }
}

async function invenioDraft(
  target: RepositoryTarget,
  meta: DepositMeta,
  pkg: DepositPackage,
  deps: RepositoryDeps,
): Promise<RepositoryDraft> {
  const headers = {
    ...bearer(target.token),
    'content-type': 'application/json',
  }

  const created = await call(
    deps,
    joinUrl(target.baseUrl, '/api/records'),
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        access: { record: 'public', files: 'public' },
        files: { enabled: true },
        metadata: {
          resource_type: { id: 'dataset' },
          title: meta.title,
          description: meta.description,
          publication_date: meta.publicationDate,
          publisher: meta.publisher,
          creators: meta.creators.map((c) => ({
            person_or_org: { type: 'personal', ...personName(c.name) },
          })),
          rights: [{ id: meta.license.id }],
          subjects: meta.keywords.map((k) => ({ subject: k })),
        },
      }),
    },
    'Creating the InvenioRDM draft',
  )

  const id = asString(created.id)

  if (!id) throw new RepositoryError('The repository did not return a draft.')
  const files = joinUrl(target.baseUrl, `/api/records/${id}/draft/files`)
  const key = encodeURIComponent(pkg.name)
  await call(
    deps,
    files,
    { method: 'POST', headers, body: JSON.stringify([{ key: pkg.name }]) },
    'Registering the package',
  )
  await call(
    deps,
    `${files}/${key}/content`,
    {
      method: 'PUT',
      headers: {
        ...bearer(target.token),
        'content-type': 'application/octet-stream',
      },
      body: pkg.bytes,
    },
    'Uploading the package',
  )
  await call(
    deps,
    `${files}/${key}/commit`,
    { method: 'POST', headers: bearer(target.token) },
    'Finishing the upload',
  )
  let doi: string | null = null

  try {
    const reserved = await call(
      deps,
      joinUrl(target.baseUrl, `/api/records/${id}/draft/pids/doi`),
      { method: 'POST', headers: bearer(target.token) },
      'Reserving a DOI',
    )

    doi = asString(
      jsonField(jsonField(jsonField(reserved, 'pids'), 'doi'), 'identifier'),
    )
  } catch (error) {
    if (
      !(error instanceof RepositoryError) ||
      error.status === 401 ||
      error.status === 403
    )
      throw error
  }

  return {
    remoteId: id,
    draftUrl: joinUrl(target.baseUrl, `/uploads/${id}`),
    doi,
  }
}

async function invenioPublish(
  target: RepositoryTarget,
  remoteId: string,
  deps: RepositoryDeps,
): Promise<RepositoryRecord> {
  const done = await call(
    deps,
    joinUrl(target.baseUrl, `/api/records/${remoteId}/draft/actions/publish`),
    { method: 'POST', headers: bearer(target.token) },
    'Publishing the record',
  )

  const doi = asString(
    jsonField(jsonField(jsonField(done, 'pids'), 'doi'), 'identifier'),
  )

  if (!doi)
    throw new RepositoryError(
      'The record is public but this repository gave it no DOI.',
    )

  return {
    doi,
    recordUrl:
      asString(jsonField(jsonField(done, 'links'), 'self_html')) ??
      joinUrl(target.baseUrl, `/records/${asString(done.id) ?? remoteId}`),
  }
}

async function figshareDraft(
  target: RepositoryTarget,
  meta: DepositMeta,
  pkg: DepositPackage,
  deps: RepositoryDeps,
): Promise<RepositoryDraft> {
  const headers = {
    ...bearer(target.token),
    'content-type': 'application/json',
  }

  const licenses = await fetchFigshareLicenses(target, deps)

  const license =
    licenses.find(
      (l) => l.url.replace(/\/+$/, '') === meta.license.url.replace(/\/+$/, ''),
    ) ??
    licenses.find((l) =>
      l.name
        .toLowerCase()
        .includes(meta.license.id.split('-').slice(0, 2).join(' ')),
    )

  if (!license) {
    throw new RepositoryError(
      `Figshare does not offer the licence ${meta.license.name}. Pick another.`,
    )
  }

  const categories = (target.collection ?? '')
    .split(',')
    .map((c) => Number(c.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)

  const created = await call(
    deps,
    joinUrl(target.baseUrl, '/account/articles'),
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: meta.title,
        description: meta.description,
        defined_type: 'dataset',
        tags: meta.keywords,
        keywords: meta.keywords,
        license: license.value,
        categories,
        authors: meta.creators.map((c) => ({ name: c.name })),
      }),
    },
    'Creating the Figshare item',
  )

  const location = asString(created.location)
  const id = location?.match(/(\d+)\/?$/)?.[1]

  if (!id)
    throw new RepositoryError('Figshare did not return an item to upload to.')
  const article = joinUrl(target.baseUrl, `/account/articles/${id}`)
  const md5 = createHash('md5').update(pkg.bytes).digest('hex')

  const file = await call(
    deps,
    `${article}/files`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: pkg.name, size: pkg.bytes.length, md5 }),
    },
    'Registering the package',
  )

  const fileUrl = asString(file.location)

  if (!fileUrl) throw new RepositoryError('Figshare did not return an upload.')

  const info = await call(
    deps,
    fileUrl,
    { headers: bearer(target.token) },
    'Reading the upload',
  )

  const uploadUrl = asString(info.upload_url)

  if (!uploadUrl)
    throw new RepositoryError('Figshare did not return an upload address.')

  const plan = await call(
    deps,
    uploadUrl,
    { headers: bearer(target.token) },
    'Planning the upload',
  )

  const uploadPart = z.object({
    partNo: z.number(),
    startOffset: z.number(),
    endOffset: z.number(),
  })

  const parts = z.array(uploadPart).safeParse(plan.parts).data ?? []

  for (const part of parts) {
    await call(
      deps,
      `${uploadUrl}/${part.partNo}`,
      {
        method: 'PUT',
        headers: bearer(target.token),
        body: pkg.bytes.subarray(part.startOffset, part.endOffset + 1),
      },
      'Uploading the package',
    )
  }

  await call(
    deps,
    fileUrl,
    { method: 'POST', headers: bearer(target.token) },
    'Finishing the upload',
  )
  let doi: string | null = null

  try {
    const reserved = await call(
      deps,
      `${article}/reserve_doi`,
      { method: 'POST', headers: bearer(target.token) },
      'Reserving a DOI',
    )

    doi = asString(reserved.doi)
  } catch (error) {
    if (
      !(error instanceof RepositoryError) ||
      error.status === 401 ||
      error.status === 403
    )
      throw error
  }

  return {
    remoteId: id,
    draftUrl: `https://figshare.com/account/articles/${id}`,
    doi,
  }
}

async function fetchFigshareLicenses(
  target: RepositoryTarget,
  deps: RepositoryDeps,
): Promise<Array<{ value: number; name: string; url: string }>> {
  const fetcher: RepoFetch = deps.fetch ?? nativeFetch

  const res = await fetcher(joinUrl(target.baseUrl, '/account/licenses'), {
    headers: bearer(target.token),
  })

  if (!res.ok)
    throw new RepositoryError(
      `Reading Figshare's licences failed (${res.status})`,
      res.status,
    )

  const list = z
    .array(
      z.object({
        value: z.number(),
        name: z.string(),
        url: z.string(),
      }),
    )
    .safeParse(await res.json()).data

  return list ?? []
}

async function figsharePublish(
  target: RepositoryTarget,
  remoteId: string,
  deps: RepositoryDeps,
): Promise<RepositoryRecord> {
  const article = joinUrl(target.baseUrl, `/account/articles/${remoteId}`)
  await call(
    deps,
    `${article}/publish`,
    { method: 'POST', headers: bearer(target.token) },
    'Publishing on Figshare',
  )

  const pub = await call(
    deps,
    joinUrl(target.baseUrl, `/articles/${remoteId}`),
    { headers: bearer(target.token) },
    'Reading the published item',
  )

  const doi = asString(pub.doi)

  if (!doi)
    throw new RepositoryError('Figshare published the item but gave no DOI.')

  return {
    doi,
    recordUrl: asString(pub.url_public_html) ?? `https://doi.org/${doi}`,
  }
}

function dvField<T>(
  typeName: string,
  value: T,
  multiple = false,
  typeClass = 'primitive',
) {
  return { typeName, multiple, typeClass, value }
}

async function dataverseDraft(
  target: RepositoryTarget,
  meta: DepositMeta,
  pkg: DepositPackage,
  deps: RepositoryDeps,
): Promise<RepositoryDraft> {
  if (!target.collection) {
    throw new RepositoryError(
      'This Dataverse needs the alias of the collection to deposit into.',
    )
  }

  const headers = {
    'x-dataverse-key': target.token,
    'content-type': 'application/json',
  }

  const created = await call(
    deps,
    joinUrl(
      target.baseUrl,
      `/api/dataverses/${encodeURIComponent(target.collection)}/datasets`,
    ),
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        datasetVersion: {
          license: { name: meta.license.name, uri: meta.license.url },
          metadataBlocks: {
            citation: {
              displayName: 'Citation Metadata',
              fields: [
                dvField('title', meta.title),
                dvField(
                  'author',
                  meta.creators.map((c) => ({
                    authorName: dvField('authorName', c.name),
                  })),
                  true,
                  'compound',
                ),
                dvField(
                  'datasetContact',
                  [
                    {
                      datasetContactName: dvField(
                        'datasetContactName',
                        meta.creators[0]?.name ?? meta.publisher,
                      ),
                      datasetContactEmail: dvField(
                        'datasetContactEmail',
                        meta.contactEmail ?? 'unknown@example.org',
                      ),
                    },
                  ],
                  true,
                  'compound',
                ),
                dvField(
                  'dsDescription',
                  [
                    {
                      dsDescriptionValue: dvField(
                        'dsDescriptionValue',
                        meta.description,
                      ),
                    },
                  ],
                  true,
                  'compound',
                ),
                dvField('subject', ['Other'], true, 'controlledVocabulary'),
                dvField(
                  'keyword',
                  meta.keywords.map((k) => ({
                    keywordValue: dvField('keywordValue', k),
                  })),
                  true,
                  'compound',
                ),
              ],
            },
          },
        },
      }),
    },
    'Creating the Dataverse dataset',
  )

  const persistentId = asString(
    jsonField(jsonField(created, 'data'), 'persistentId'),
  )

  if (!persistentId)
    throw new RepositoryError('Dataverse did not return a dataset identifier.')
  const form = new FormData()
  form.append(
    'file',

    new Blob([new Uint8Array(pkg.bytes)], { type: 'application/zip' }),
    pkg.name,
  )
  form.append(
    'jsonData',
    JSON.stringify({
      description: 'RO-Crate package from Sheetbase',
      restrict: false,
    }),
  )
  await call(
    deps,
    joinUrl(
      target.baseUrl,
      `/api/datasets/:persistentId/add?persistentId=${encodeURIComponent(persistentId)}`,
    ),
    {
      method: 'POST',
      headers: { 'x-dataverse-key': target.token },
      body: form,
    },
    'Uploading the package to Dataverse',
  )

  return {
    remoteId: persistentId,
    draftUrl: joinUrl(
      target.baseUrl,
      `/dataset.xhtml?persistentId=${encodeURIComponent(persistentId)}&version=DRAFT`,
    ),
    doi: persistentId.replace(/^doi:/, ''),
  }
}

async function dataversePublish(
  target: RepositoryTarget,
  remoteId: string,
  deps: RepositoryDeps,
): Promise<RepositoryRecord> {
  const done = await call(
    deps,
    joinUrl(
      target.baseUrl,
      `/api/datasets/:persistentId/actions/:publish?persistentId=${encodeURIComponent(remoteId)}&type=major`,
    ),
    { method: 'POST', headers: { 'x-dataverse-key': target.token } },
    'Publishing on Dataverse',
  )

  const doi = remoteId.replace(/^doi:/, '')

  return {
    doi,
    recordUrl:
      asString(jsonField(jsonField(done, 'data'), 'persistentUrl')) ??
      `https://doi.org/${doi}`,
  }
}

export function createDraft(
  target: RepositoryTarget,
  meta: DepositMeta,
  pkg: DepositPackage,
  deps: RepositoryDeps = {},
): Promise<RepositoryDraft> {
  switch (target.kind) {
    case 'zenodo':
      return zenodoDraft(target, meta, pkg, deps)
    case 'invenio':
      return invenioDraft(target, meta, pkg, deps)
    case 'figshare':
      return figshareDraft(target, meta, pkg, deps)
    case 'dataverse':
      return dataverseDraft(target, meta, pkg, deps)
  }
}

export function publishDraft(
  target: RepositoryTarget,
  remoteId: string,
  deps: RepositoryDeps = {},
): Promise<RepositoryRecord> {
  switch (target.kind) {
    case 'zenodo':
      return zenodoPublish(target, remoteId, deps)
    case 'invenio':
      return invenioPublish(target, remoteId, deps)
    case 'figshare':
      return figsharePublish(target, remoteId, deps)
    case 'dataverse':
      return dataversePublish(target, remoteId, deps)
  }
}
