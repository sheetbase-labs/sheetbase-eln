import { z } from 'zod'

import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'

type Rpc = Pick<DataClient, 'rpc'>

type Lister = Pick<DataClient, 'list'>

export interface LakeSettings {
  enabled: boolean
  exporterUserId: string | null
  lastRunAt: string | null
  lastStatus: string | null
  lastError: string | null
  refreshRequestedAt: string | null
  canIssueLogins: boolean
  tableCount: number
}

export interface LakeColumn {
  name: string
  type: string
}

export interface LakeTable {
  id: string
  source_kind: 'model_view' | 'dataset' | 'dataset_live'
  source_label: string
  table_name: string
  aliases: string[]
  status: 'pending' | 'ready' | 'failed' | 'retired'
  row_count: number
  byte_size: number
  file_count: number
  columns: LakeColumn[]
  snapshots: { snapshot_id: number; at: string }[]
  last_snapshot_at: string | null
  last_error: string | null
}

export interface LakeLogin {
  id: string
  name: string
  username: string
  created_at: string
  expires_at: string | null
  revoked_at: string | null
  last_used_at: string | null
  status: 'active' | 'expired' | 'revoked' | 'suspended'
}

export interface LakeLoginSecret {
  id: string
  username: string
  secret: string
  expires_at: string | null
}

export interface OntologySettings {
  enabled: boolean
  ontologies: string[]
}

export interface OntologyAnnotation {
  id: string
  target_kind:
    'model_field' | 'schema_field' | 'definition_field' | 'vocabulary_term'
  target_id: string
  ontology: string
  iri: string
  short_form: string | null
  label: string
}

export interface OntologyTermHit {
  iri: string
  label: string
  ontology: string
  shortForm?: string | null
  description?: string | null
}

const ontologyTermHitSchema = z.object({
  iri: z.string(),
  label: z.string(),
  ontology: z.string(),
  shortForm: z.string().nullish(),
  description: z.string().nullish(),
})

const ontologySearchResponse = z.object({
  terms: z.array(ontologyTermHitSchema),
})

const failureBodySchema = z.object({ message: z.string().optional() })

export type RepositoryKind = 'zenodo' | 'invenio' | 'figshare' | 'dataverse'

export interface PublicationTarget {
  id: string
  kind: RepositoryKind
  name: string
  base_url: string
  collection: string | null
  license: string
  enabled: boolean
  token_set: boolean
}

export type PublicationStatus =
  | 'queued'
  | 'sending'
  | 'draft'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'discarded'

export interface Publication {
  id: string
  target_id: string
  object_kind: 'experiment' | 'dataset_version'
  object_id: string
  title: string
  license: string
  status: PublicationStatus
  doi: string | null
  record_url: string | null
  draft_url: string | null
  package_name: string | null
  package_bytes: number | null
  includes_run_crate: boolean
  last_error: string | null
  created_at: string
  published_at: string | null
}

export const openDataKeys = {
  lake: (ws: string) => ['lake-settings', ws] as const,
  lakeTables: (ws: string) => ['lake-tables', ws] as const,
  lakeLogins: (ws: string) => ['lake-logins', ws] as const,
  ontology: (ws: string) => ['ontology-settings', ws] as const,
  annotations: (kind: string, id: string) =>
    ['ontology-annotations', kind, id] as const,
  targets: (ws: string) => ['publication-targets', ws] as const,
  publications: (kind: string, id: string) =>
    ['publications', kind, id] as const,
}

export const fetchLakeSettings = (c: Rpc, ws: string) =>
  c.rpc<LakeSettings>('lake_settings', { p_workspace_id: ws })

export const setLakeSettings = (c: Rpc, ws: string, enabled: boolean) =>
  c.rpc<LakeSettings>('set_lake_settings', {
    p_workspace_id: ws,
    p_enabled: enabled,
  })

export const requestLakeRefresh = (c: Rpc, ws: string) =>
  c.rpc<LakeSettings>('request_lake_refresh', { p_workspace_id: ws })

export const fetchLakeTables = (c: Lister) =>
  c.list<LakeTable>(
    'lake_tables',
    '?select=id,source_kind,source_label,table_name,aliases,status,row_count,byte_size,file_count,columns,snapshots,last_snapshot_at,last_error&status=neq.retired&order=table_name.asc',
  )

export const fetchLakeLogins = (c: Rpc, ws: string) =>
  c.rpc<LakeLogin[]>('list_lake_credentials', { p_workspace_id: ws })

export async function createLakeLogin(
  c: Rpc,
  ws: string,
  input: { name: string; expiresAt: string | null },
): Promise<LakeLoginSecret> {
  const rows = await c.rpc<LakeLoginSecret[] | LakeLoginSecret>(
    'create_lake_credential',
    {
      p_workspace_id: ws,
      p_name: input.name,
      p_expires_at: input.expiresAt,
    },
  )

  return Array.isArray(rows) ? rows[0] : rows
}

export const revokeLakeLogin = (c: Rpc, ws: string, id: string) =>
  c.rpc<void>('revoke_lake_credential', {
    p_workspace_id: ws,
    p_credential_id: id,
  })

export const fetchOntologySettings = (c: Rpc, ws: string) =>
  c.rpc<OntologySettings>('ontology_settings', { p_workspace_id: ws })

export const setOntologySettings = (
  c: Rpc,
  ws: string,
  input: { enabled: boolean; ontologies?: string[] | null },
) =>
  c.rpc<OntologySettings>('set_ontology_settings', {
    p_workspace_id: ws,
    p_enabled: input.enabled,
    p_ontologies: input.ontologies ?? null,
  })

export const fetchAnnotations = (c: Lister, kind: string, id: string) =>
  c.list<OntologyAnnotation>(
    'ontology_annotations',
    `?select=id,target_kind,target_id,ontology,iri,short_form,label&target_kind=eq.${kind}&target_id=eq.${id}&order=created_at.asc`,
  )

export const linkOntologyTerm = (
  c: Rpc,
  input: {
    workspaceId: string
    kind: OntologyAnnotation['target_kind']
    targetId: string
    term: OntologyTermHit
  },
) =>
  c.rpc<OntologyAnnotation>('link_ontology_term', {
    p_workspace_id: input.workspaceId,
    p_target_kind: input.kind,
    p_target_id: input.targetId,
    p_ontology: input.term.ontology,
    p_iri: input.term.iri,
    p_label: input.term.label,
    p_short_form: input.term.shortForm ?? null,
  })

export const unlinkOntologyTerm = (c: Rpc, id: string) =>
  c.rpc<void>('unlink_ontology_term', { p_annotation_id: id })

export async function searchOntology(
  query: string,
  signal?: AbortSignal,
): Promise<OntologyTermHit[]> {
  const res = await fetch(
    `/api/ontology/search?q=${encodeURIComponent(query)}`,
    { signal },
  )

  if (!res.ok) {
    const body = failureBodySchema.safeParse(await res.json().catch(() => null))

    throw new Error(
      (body.success ? body.data.message : undefined) ??
        'Ontology search is not available.',
    )
  }

  const body = ontologySearchResponse.safeParse(await res.json())

  if (!body.success) throw new Error('Ontology search is not available.')

  return body.data.terms
}

export const fetchPublicationTargets = (c: Lister) =>
  c.list<PublicationTarget>(
    'publication_targets',
    '?select=id,kind,name,base_url,collection,license,enabled,token_set&order=name.asc',
  )

export const savePublicationTarget = (
  c: Rpc,
  input: {
    workspaceId: string
    id: string | null
    kind: RepositoryKind
    name: string
    baseUrl: string
    collection: string | null
    license: string
    enabled: boolean
  },
) =>
  c.rpc<PublicationTarget>('save_publication_target', {
    p_workspace_id: input.workspaceId,
    p_id: input.id,
    p_kind: input.kind,
    p_name: input.name,
    p_base_url: input.baseUrl,
    p_collection: input.collection,
    p_license: input.license,
    p_enabled: input.enabled,
  })

export const deletePublicationTarget = (c: Rpc, id: string) =>
  c.rpc<void>('delete_publication_target', { p_id: id })

const PUBLICATION_SELECT =
  'id,target_id,object_kind,object_id,title,license,status,doi,record_url,draft_url,package_name,package_bytes,includes_run_crate,last_error,created_at,published_at'

export const fetchPublications = (c: Lister, kind: string, objectId: string) =>
  c.list<Publication>(
    'publications',
    `?select=${PUBLICATION_SELECT}&object_kind=eq.${kind}&object_id=eq.${objectId}&order=created_at.desc`,
  )

export const requestPublication = (
  c: Rpc,
  input: {
    targetId: string
    kind: Publication['object_kind']
    objectId: string
    title: string
    license: string
  },
) =>
  c.rpc<Publication>('request_publication', {
    p_target_id: input.targetId,
    p_object_kind: input.kind,
    p_object_id: input.objectId,
    p_title: input.title,
    p_license: input.license,
  })

export const publishPublication = (c: Rpc, id: string) =>
  c.rpc<Publication>('publish_publication', { p_id: id })

export const discardPublication = (c: Rpc, id: string) =>
  c.rpc<Publication>('discard_publication', { p_id: id })

export const retryPublication = (c: Rpc, id: string) =>
  c.rpc<Publication>('retry_publication', { p_id: id })

export function lakeSnippets(input: {
  workspaceId: string
  appUrl: string
  host: string
  port: number
  database: string
  username: string
  secret: string
}) {
  const hex = input.workspaceId.replace(/-/g, '')
  const filesUrl = `${input.appUrl.replace(/\/$/, '')}/api/lake/files/${input.workspaceId}/`
  const catalogue = `ducklake:postgres:dbname=${input.database} host=${input.host} port=${input.port} user=${input.username} password=${input.secret}`

  const duckdb = `INSTALL ducklake; INSTALL postgres; INSTALL httpfs;
CREATE SECRET lab_files (TYPE http, BEARER_TOKEN '${input.secret}');
ATTACH '${catalogue}' AS lab (
  DATA_PATH '${filesUrl}',
  OVERRIDE_DATA_PATH true,
  METADATA_SCHEMA 'lake_${hex}',
  READ_ONLY
);
SELECT * FROM lab.main.<table> LIMIT 10;`

  const polars = `import duckdb

con = duckdb.connect()
con.sql("""
${duckdb.replace('SELECT * FROM lab.main.<table> LIMIT 10;', '')}
""")
df = con.sql("SELECT * FROM lab.main.<table>").pl()  # a Polars DataFrame`

  const spark = `# Spark reads the Parquet files DuckDB lists for a table. Fetch them with the
# same login (an Authorization: Bearer header) or let DuckDB hand Spark a copy:
import duckdb

con = duckdb.connect()
con.sql("""
${duckdb.replace('SELECT * FROM lab.main.<table> LIMIT 10;', "COPY (SELECT * FROM lab.main.<table>) TO '/tmp/<table>.parquet';")}
""")
df = spark.read.parquet("/tmp/<table>.parquet")`

  const catalogueUrl = `${input.appUrl.replace(/\/$/, '')}/api/lake/iceberg/${input.workspaceId}`

  const iceberg = `# The same tables as Iceberg, read-only. pip install "pyiceberg[sql-sqlite]" fsspec aiohttp
import fsspec
from pyiceberg.catalog import load_catalog
from pyiceberg.io.fsspec import FsspecFileIO

class SheetbaseFileIO(FsspecFileIO):
    # The files are served over https and need the same login.
    def __init__(self, properties):
        super().__init__(properties)
        web = lambda props: fsspec.filesystem(
            "https", headers={"Authorization": "Bearer ${input.secret}"}
        )
        self._scheme_to_fs["https"] = web
        self._scheme_to_fs["http"] = web

catalog = load_catalog(
    "lab",
    type="rest",
    uri="${catalogueUrl}",
    token="${input.secret}",
    **{"py-io-impl": f"{__name__}.SheetbaseFileIO"},
)
table = catalog.load_table("main.<table>")
df = table.scan().to_pandas()

# DuckDB reads the same catalogue:
#   INSTALL iceberg; INSTALL httpfs;
#   CREATE SECRET lab_files (TYPE http, BEARER_TOKEN '${input.secret}');
#   CREATE SECRET lab_catalogue (TYPE iceberg, TOKEN '${input.secret}');
#   ATTACH 'lab' AS lab (TYPE iceberg, ENDPOINT '${catalogueUrl}',
#     AUTHORIZATION_TYPE 'oauth2', SECRET lab_catalogue);
#   SELECT * FROM lab.main.<table> LIMIT 10;`

  const phlo = `# Phlo and dlt. Install the source from the Sheetbase repository (it is not on PyPI yet):
#   pip install "phlo-sheetbase @ git+https://github.com/sheetbase-labs/sheetbase-eln#subdirectory=sdks/phlo"
# Loads every open table, only the ones that changed since the last run, with
# each column's unit and description in sheetbase_columns.
import dlt
from phlo_sheetbase import sheetbase_source

pipeline = dlt.pipeline("sheetbase", destination="duckdb", dataset_name="lab")
pipeline.run(
    sheetbase_source(
        url="${input.appUrl.replace(/\/$/, '')}",
        workspace_id="${input.workspaceId}",
        token="${input.secret}",
    )
)

# Into Phlo's own Iceberg tables (Trino then reads them, units and descriptions
# as column comments):
#   from phlo_sheetbase import SheetbaseLake
#   from phlo_sheetbase.phlo_load import load_into_phlo
#   load_into_phlo(SheetbaseLake(url, workspace_id, token))
# Run it from your Phlo project folder. It works on the Docker-free puddle stack
# (DuckLake) as well as Iceberg with Nessie.`

  return { duckdb, polars, spark, iceberg, phlo, filesUrl, catalogueUrl }
}

export function describeOpenDataError(cause: unknown): string {
  if (!(cause instanceof DataClientError)) {
    return cause instanceof Error
      ? cause.message
      : 'That didn’t work. Try again.'
  }

  if (/duplicate key/i.test(cause.message)) {
    return 'A repository with that name already exists.'
  }

  if (cause.code === '42501' && cause.message.trim() === '') {
    return 'You don’t have access to do that.'
  }

  return cause.message
}
