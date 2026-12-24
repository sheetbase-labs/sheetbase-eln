import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

// Every api function that takes a record and writes, and whose body does not
// itself refuse a locked record, must be named below. A new one fails this
// test until someone tries it against a locked experiment (see
// locked-record-holds.test.ts) and files it under what they found. The lock
// is a database rule, so a screen, API, MCP tool, assistant action or SDK call
// must never be the thing that keeps it.

/** Tried against a locked record and refused (by the function, a trigger or row security). */
const REFUSED_WHEN_LOCKED = [
  'add_record_alias',
  'remove_record_alias',
  'create_sheet_instance',
  'create_sheet_instance_core0311',
  'create_sheet_instance_from_definition',
  'create_sheet_instance_from_definition_core0311',
  'set_experiment_fields',
  'create_experiment_part',
  'insert_block',
  'insert_sheet_block',
  'create_record_link',
  'set_parts_sign_off',
  'split_record_into_parts',
  'submit_record_revision',
  'submit_record_revision_core067',
  'start_experiment_series',
  'dissolve_experiment_series',
]

/** Allowed on a locked record on purpose: none of them changes what was signed. */
const ALLOWED_ON_PURPOSE = [
  'assign_record',
  'create_record_comment',
  'follow_record',
  'unfollow_record',
]

/** Allowed on a locked record, waiting for a decision on whether they should be. */
const ALLOWED_AWAITING_DECISION = [
  'set_experiment_decision',
  'move_record_to_project',
]

/**
 * Not yet tried against a locked record. Take a name out by testing it and
 * moving it to one of the lists above; never add a name here.
 */
const NOT_YET_TRIED = [
  'add_records_to_legal_hold',
  'archive_sample',
  'create_legal_hold',
  'create_plate_run',
  'create_plate_worklist',
  'decide_request',
  'delete_experiment_draft',
  'dispose_sample',
  'edit_sample',
  'link_plate_run',
  'link_study_deliverable_evidence',
  'quarantine_sample',
  'receive_sample',
  'record_code_cell_run',
  'record_sample_label_print',
  'record_stocktake_scan',
  'release_sample',
  'request_repeat',
  'request_schedule_proposal',
  'restore_sample',
  'save_trail_evidence',
  'set_material_safety',
  'set_material_sds',
  'set_registry_sameness_value',
  'share_record_with_client',
  'start_experiment',
  'transfer_sample',
  'unshare_record_with_client',
  'upgrade_record_model_record',
]

let migrator: Client

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
})

afterAll(async () => {
  await migrator?.end()
})

describe('functions that write to a record know about the lock', () => {
  it('names every one that does not refuse a locked record itself', async () => {
    const { rows } = await migrator.query<{ name: string }>(`
      SELECT DISTINCT p.proname AS name
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'api' AND p.prokind = 'f'
         AND pg_get_function_arguments(p.oid)
             ~ 'p_record_id|p_experiment_id|p_notebook_record_id|p_source_record_id'
         AND pg_get_functiondef(p.oid)
             ~* '(insert into|update api\\.|update internal\\.|delete from)'
         AND pg_get_functiondef(p.oid) !~* 'locked_at|is locked|SB011'
       ORDER BY 1`)

    const named = [
      ...REFUSED_WHEN_LOCKED,
      ...ALLOWED_ON_PURPOSE,
      ...ALLOWED_AWAITING_DECISION,
      ...NOT_YET_TRIED,
    ].sort()

    expect(rows.map((row) => row.name)).toEqual(named)
  })
})
