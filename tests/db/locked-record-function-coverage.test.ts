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
  // Only a draft experiment can move or start or be deleted; a signed one never is.
  'move_record_to_project',
  'start_experiment',
  'delete_experiment_draft',
  // Samples: the row is not updatable under row security once locked.
  'edit_sample',
  'archive_sample',
  'dispose_sample',
  'quarantine_sample',
  'release_sample',
  'receive_sample',
  'restore_sample',
  // Plate runs and worklists made for a record.
  'create_plate_run',
  'link_plate_run',
  'create_plate_worklist',
  // The conclusion.
  'set_experiment_decision',
  // The report is what it writes to; the experiments compared are only read.
  'compare_report_records',
]

/** Allowed on a locked record on purpose: none of them changes what was signed. */
const ALLOWED_ON_PURPOSE = [
  // A signed sample still sits in a freezer; a move is physical, so it stays
  // allowed and lands in the sample's history while the signed copy keeps the
  // value it was signed with.
  'transfer_sample',
  'assign_record',
  'create_record_comment',
  'follow_record',
  'unfollow_record',
  // Holds must reach signed records; that is what they are for.
  'create_legal_hold',
  'add_records_to_legal_hold',
  // Evidence of the path someone took through the app, saved beside the record.
  'save_trail_evidence',
  // These add a row of their own beside the record (an event, a run, a safety
  // sheet, a scan, a link from a study, a proposal, a new request) and leave
  // the record row and what it holds as they were. Read, not run, against a
  // locked record: each writes only to its own table.
  'link_study_deliverable_evidence',
  'record_code_cell_run',
  'record_sample_label_print',
  'record_stocktake_scan',
  'request_repeat',
  'request_schedule_proposal',
  'set_material_safety',
  'set_material_sds',
  'set_registry_sameness_value',
  // Sharing with a client is only offered for an approved record, which is a
  // locked one; that is what it is for.
  'share_record_with_client',
  'unshare_record_with_client',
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

    const named = [...REFUSED_WHEN_LOCKED, ...ALLOWED_ON_PURPOSE].sort()

    expect(rows.map((row) => row.name)).toEqual(named)
  })
})
