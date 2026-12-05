import type { PipelineActionDefinition } from './actions'

export const PIPELINE_ACTIONS_CORE: PipelineActionDefinition[] = [
  {
    operation: 'insert_block',
    rpc: 'insert_block',
    label: 'Insert a notebook block',
    description:
      'Insert a block into a notebook record, after a named block. A step may propose this instead of doing it.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_type',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_payload',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_payload_schema_version',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_after_block_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_expected_structure_version',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_before_block_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
    proposalKind: 'notebook_block.insert',
  },
  {
    operation: 'create_project',
    rpc: 'create_project',
    label: 'Create project',
    description: 'Create a project in the run workspace.',
    arguments: [
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_model_record',
    rpc: 'create_model_record',
    label: 'Create record',
    description:
      'Create an experiment, sample, material, report or supported model record in a project.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_tags',
        type: 'text[]',
        required: false,
        nullable: false,
      },
      {
        name: 'p_properties',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_custom_fields',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_record_custom_fields',
    rpc: 'update_record_custom_fields',
    label: 'Update record properties',
    description:
      'Update workspace properties using the current record metadata version.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_values',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'archive_record',
    rpc: 'archive_record',
    label: 'Archive record',
    description: 'Archive a record using the current metadata version.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'restore_record',
    rpc: 'restore_record',
    label: 'Restore record',
    description:
      'Restore an archived record using the current metadata version.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_record_link',
    rpc: 'create_record_link',
    label: 'Link records',
    description:
      'Create a link from a source record to a target record in the workspace.',
    arguments: [
      {
        name: 'p_source_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_identifier',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_link_type',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_label',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'transfer_sample',
    rpc: 'transfer_sample',
    label: 'Move sample',
    description:
      'Record a sample storage transfer with chain-of-custody evidence.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_to_location',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'receive_sample',
    rpc: 'receive_sample',
    label: 'Receive sample stock',
    description: 'Add sample stock and record the receipt.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_location',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'consume_sample',
    rpc: 'consume_sample',
    label: 'Consume sample stock',
    description: 'Reduce sample stock and record its use.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'edit_sample',
    rpc: 'edit_sample',
    label: 'Update sample details',
    description: 'Update sample metadata without bypassing custody operations.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_properties',
        type: 'jsonb',
        required: true,
        nullable: true,
      },
      {
        name: 'p_tags',
        type: 'text[]',
        required: true,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_custom_fields',
        type: 'jsonb',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'archive_sample',
    rpc: 'archive_sample',
    label: 'Archive sample',
    description: 'Archive a sample with custody evidence',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'restore_sample',
    rpc: 'restore_sample',
    label: 'Restore sample',
    description: 'Restore an archived sample with custody evidence.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'mark_reagent_ordered',
    rpc: 'mark_reagent_ordered',
    label: 'Mark an order as placed',
    description:
      'Mark a requested reagent order as ordered, with its supplier, price and currency.',
    arguments: [
      {
        name: 'p_order_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_order_reference',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_expected_on',
        type: 'date',
        required: false,
        nullable: true,
      },
      {
        name: 'p_supplier',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_supplier_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_total_price',
        type: 'numeric',
        required: false,
        nullable: true,
      },
      {
        name: 'p_currency',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
    proposalKind: 'reagent_order.mark_ordered',
  },
  {
    operation: 'set_reagent_order_price',
    rpc: 'set_reagent_order_price',
    label: 'Set the price of an order',
    description:
      'Record or change what a reagent order cost, so spend adds up. Needs the right to place orders.',
    arguments: [
      {
        name: 'p_order_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_total_price',
        type: 'numeric',
        required: true,
        nullable: true,
      },
      {
        name: 'p_currency',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
    proposalKind: 'reagent_order.set_price',
  },
  {
    operation: 'set_instrument_rate',
    rpc: 'set_instrument_rate',
    label: 'Set an instrument’s recharge rate',
    description:
      'Set what each booked hour of an instrument is charged, or no charge with an empty rate. Needs the right to manage instruments.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_rate_per_hour',
        type: 'numeric',
        required: true,
        nullable: true,
      },
      {
        name: 'p_currency',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
    proposalKind: 'instrument_rate.set',
  },
  {
    operation: 'queue_instrument_job',
    rpc: 'queue_instrument_job',
    label: 'Send worklist to instrument',
    description:
      'Queue a planned worklist for a robot. The agent puts it on the robot and a person presses Start in Sheetbase.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_worklist_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_note',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'request_schedule_proposal',
    rpc: 'request_schedule_proposal',
    label: 'Request a schedule',
    description:
      'Ask the scheduler to propose bookings for the parts of an experiment. Nothing is booked until a person accepts the proposal.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_slipped_part_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'request_pipeline_reproduction',
    rpc: 'request_pipeline_reproduction',
    label: 'Reproduce a run',
    description:
      'Run a finished pipeline run again from its pinned version, settings and inputs in scratch space and record whether the result matches.',
    arguments: [
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_step_done',
    rpc: 'set_step_done',
    label: 'Finish or reopen a step',
    description:
      'Tick a protocol step as done, or reopen it, with an optional note. Records who finished it and when.',
    arguments: [
      {
        name: 'p_block_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_done',
        type: 'boolean',
        required: false,
        nullable: false,
      },
      {
        name: 'p_note',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_part_done',
    rpc: 'set_part_done',
    label: 'Finish or reopen a part',
    description:
      'Mark a part of an experiment that has no steps as done, or reopen it. A part with steps is done when its steps are.',
    arguments: [
      {
        name: 'p_part_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_done',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_part_gate',
    rpc: 'set_part_gate',
    label: 'Set when a part opens',
    description:
      'Make a part of an experiment open only when earlier work is done (a table filled, a step done, samples linked), and say whether it warns or blocks until then. Leave the conditions out to take the rule off.',
    arguments: [
      {
        name: 'p_part_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_conditions',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_gate_mode',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_steps_in_order',
        type: 'boolean',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_compound_lot',
    rpc: 'add_compound_lot',
    label: 'Add a lot to a compound',
    description:
      'Make a new lot of a registered compound, linked to it, in the same project.',
    arguments: [
      {
        name: 'p_compound_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_custom_fields',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'request_part_signoff',
    rpc: 'request_part_signoff',
    label: 'Ask someone to sign off a part',
    description:
      'Ask a person to sign a finished part of an experiment, or to countersign a signed one. They are notified. Nothing is signed for them.',
    arguments: [
      {
        name: 'p_part_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_note',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_step_result',
    rpc: 'add_step_result',
    label: 'Record a result on a step',
    description: 'Add a measurement to the notebook against a protocol step.',
    arguments: [
      {
        name: 'p_block_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_value',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_series_member',
    rpc: 'add_series_member',
    label: 'Add an experiment to a series',
    description:
      'Put an experiment in a series, at the end unless a position is given. The experiment itself is not changed.',
    arguments: [
      {
        name: 'p_series_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_member_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_position',
        type: 'numeric',
        required: false,
        nullable: true,
      },
      {
        name: 'p_planned_on',
        type: 'date',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'remove_series_member',
    rpc: 'remove_series_member',
    label: 'Take an experiment out of its series',
    description:
      'Remove an experiment from the series it is in. The experiment itself is not changed.',
    arguments: [
      {
        name: 'p_member_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'commit_dataset_row_batch',
    rpc: 'commit_dataset_row_batch',
    label: 'Commit dataset rows',
    description:
      'Commit a validated row batch at the expected dataset revision.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_dataset_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_rows',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
    ],
  },
  {
    operation: 'snapshot_dataset',
    rpc: 'snapshot_dataset',
    label: 'Snapshot dataset',
    description: 'Create an immutable dataset version with a label.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_dataset_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'archive_dataset',
    rpc: 'archive_dataset',
    label: 'Archive dataset',
    description: 'Archive a dataset through dependency and revision checks.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_plate_run',
    rpc: 'create_plate_run',
    label: 'Add a plate run',
    description:
      'Add a plate read with its layout and readings, to be checked against its own controls on the Plates page.',
    arguments: [
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_format',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_wells',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_readout',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_config',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_design_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_plate_worklist',
    rpc: 'create_plate_worklist',
    label: 'Make a liquid handler worklist',
    description:
      'Make a worklist of transfers for a liquid handler from a plate run.',
    arguments: [
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_format',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_mode',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_plate',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_format',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_dest_plate',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_dest_format',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_transfers',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_plate_run_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_options',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'complete_plate_worklist',
    rpc: 'complete_plate_worklist',
    label: 'Complete a worklist',
    description:
      'Complete a worklist with what the robot really moved, optionally taking it out of the source samples.',
    arguments: [
      {
        name: 'p_worklist_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reconciled',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_purpose_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_record_withdrawals',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'archive_plate_run',
    rpc: 'archive_plate_run',
    label: 'Archive a plate run',
    description: 'Take a plate run off the Plates list.',
    arguments: [
      {
        name: 'p_plate_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_instrument_run_document',
    rpc: 'record_instrument_run_document',
    label: 'Keep the Allotrope document of a run',
    description:
      'Store the Allotrope document a Python step converted from an instrument file against its instrument run.',
    arguments: [
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_document',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_converter',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_converter_version',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_image_digest',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_vendor',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_technique',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_manifest',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_measurements',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_device',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_qc_point',
    rpc: 'record_qc_point',
    label: 'Add a quality control point',
    description:
      'Add a value to a tracked quality control series; it is judged against the series’ limits and rules.',
    arguments: [
      {
        name: 'p_series_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_value',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_at',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_label',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_instrument_run_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'acknowledge_qc_point',
    rpc: 'acknowledge_qc_point',
    label: 'Acknowledge a quality control breach',
    description:
      'Note what was done about a point that broke a rule, optionally leaving it out of the limits.',
    arguments: [
      {
        name: 'p_point_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_note',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_exclude',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'request_publication',
    rpc: 'request_publication',
    label: 'Prepare a repository draft',
    description:
      'Package an experiment or dataset version and send a draft to a publishing repository. A person publishes it from the app.',
    arguments: [
      {
        name: 'p_target_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_object_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_object_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_license',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'restore_dataset',
    rpc: 'restore_dataset',
    label: 'Restore dataset',
    description: 'Restore an archived dataset at the expected revision.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'run_contract_check',
    rpc: 'run_contract_check',
    label: 'Check a data contract',
    description:
      'Check a data contract against its data now and keep the result.',
    arguments: [
      {
        name: 'p_contract_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_study',
    rpc: 'create_study',
    label: 'Create a study',
    description:
      'Creates a study: a record that groups projects and experiments and carries the plan. Returns the study record.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_home_project_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_summary',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_starts_on',
        type: 'date',
        required: false,
        nullable: false,
      },
      {
        name: 'p_ends_on',
        type: 'date',
        required: false,
        nullable: false,
      },
      {
        name: 'p_custom_fields',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'link_study_experiment',
    rpc: 'link_study_experiment',
    label: 'Add an experiment to a study',
    description:
      'Makes an experiment part of a study. `p_relationship` is `member` by default. Returns the link.',
    arguments: [
      {
        name: 'p_study_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_experiment_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_relationship',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_study_task',
    rpc: 'create_study_task',
    label: 'Add a task or milestone to the planner',
    description:
      'Adds a task or milestone to the study planner. `p_task_type` is `task` (default) or `milestone`; `p_status` is `not_started` by default (or `in_progress`, `review`, `completed`, `blocked`, `cancelled`) and `p_priority` is `low`, `medium` (default), `high` or `critical`. Returns the task. Sends `study.task.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_task_type',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_workstream_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_priority',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_starts_at',
        type: 'timestamptz',
        required: false,
        nullable: true,
      },
      {
        name: 'p_ends_at',
        type: 'timestamptz',
        required: false,
        nullable: true,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: true,
      },
      {
        name: 'p_linked_experiment_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_linked_protocol_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_tags',
        type: 'text[]',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'edit_study_task',
    rpc: 'edit_study_task',
    label: 'Change a planner task',
    description:
      'Changes a task or milestone: title, description, status (`not_started`, `in_progress`, `review`, `completed`, `blocked`, `cancelled`), priority, dates, progress, links or tags. Leave a field out to keep it. To move a due date that people have been told about, use `move_study_task_due`, which keeps the reason. Returns the task. Sends `study.task.updated`.',
    arguments: [
      {
        name: 'p_task_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_task_type',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_priority',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_starts_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_ends_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_workstream_id',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_progress_percent',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_linked_experiment_record_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_linked_protocol_record_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_tags',
        type: 'text[]',
        required: false,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_study_task',
    rpc: 'delete_study_task',
    label: 'Delete a planner task',
    description:
      'Removes a task or milestone from the planner, with its deliverables and dependencies. Sends `study.task.deleted`.',
    arguments: [
      {
        name: 'p_task_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'move_study_task_due',
    rpc: 'move_study_task_due',
    label: 'Move a task’s due date',
    description:
      'Moves the due date and keeps the reason in the task’s history. `p_notify_client` tells the client when the task is shared with them. Returns the task. Sends `study.task.updated`.',
    arguments: [
      {
        name: 'p_task_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: true,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notify_client',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_study_task_client_visible',
    rpc: 'set_study_task_client_visible',
    label: 'Share a task with the client, or stop',
    description:
      'Shows or hides a task on the client portal, with an optional reason. Returns the task.',
    arguments: [
      {
        name: 'p_task_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_client_visible',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_dependency',
    rpc: 'delete_dependency',
    label: 'Remove a dependency between tasks',
    description: 'Removes the dependency.',
    arguments: [
      {
        name: 'p_dependency_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_study_deliverable',
    rpc: 'create_study_deliverable',
    label: 'Add a deliverable to a task',
    description:
      'Adds something the task must produce. `p_status` is `planned` (default), `in_progress`, `delivered` or `overdue`. Returns `{ id, taskId, name, status, dueAt, position }`. Sends `study.deliverable.created`.',
    arguments: [
      {
        name: 'p_task_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_study_deliverable',
    rpc: 'update_study_deliverable',
    label: 'Change a deliverable',
    description:
      'Changes a deliverable’s name, description, status or due date. Leave a field out to keep it. Returns the deliverable. Sends `study.deliverable.updated`.',
    arguments: [
      {
        name: 'p_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'snapshot_study_plan',
    rpc: 'snapshot_study_plan',
    label: 'Keep a snapshot of a study’s plan',
    description:
      'Saves the whole plan of a study as it stands, with a checksum, so a later change can be compared with it. Returns the snapshot. Sends `study.plan.snapshotted`.',
    arguments: [
      {
        name: 'p_study_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_report_definition',
    rpc: 'create_report_definition',
    label: 'Create a report',
    description:
      'Starts a report, optionally in a project and from a template. Returns the report. Sends `report.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_subtitle',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_template_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_report_definition',
    rpc: 'update_report_definition',
    label: 'Change a report',
    description:
      'Changes a report’s title, subtitle, status (`draft`, `in_review`, `approved`, `published`, `archived`) or template. Leave a field out to keep it. Returns the report. Sends `report.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_report_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_subtitle',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_template_record_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_review_submission_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'add_report_section',
    rpc: 'add_report_section',
    label: 'Add a section to a report',
    description:
      'Adds a section to the end of a report. `p_section_type` is `text` by default; `p_source_type` says where the content comes from (`free_text` by default). Returns the section.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_report_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_section_type',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_source_type',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'bind_report_section_source',
    rpc: 'bind_report_section_source',
    label: 'Point a report section at its data',
    description:
      'Fills a section from a saved revision (a chart, table or analysis), so the report always shows that exact data. `p_source_ref` says which part. Returns the section.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_section_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_revision_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_ref',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'validate_report',
    rpc: 'validate_report',
    label: 'Check a report is ready',
    description:
      'Checks every section: whether its source still exists and is unchanged. Returns the findings; nothing is changed.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_report_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'generate_report',
    rpc: 'generate_report',
    label: 'Generate a report',
    description:
      'Builds the report from its sections as they stand now and keeps the result with a checksum. `p_output_format` is `html` (default) or `pdf`. Returns the generation. Sends `report.generated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_report_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_output_format',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_plate_design',
    rpc: 'create_plate_design',
    label: 'Create a plate design',
    description:
      'Starts a plate layout. `p_format` is `96_well` by default (`6_well` to `1536_well`), with `p_rows` and `p_cols` to match. Returns the design. Sends `plate_design.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_format',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_rows',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_cols',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_validation',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'save_plate_design',
    rpc: 'save_plate_design',
    label: 'Save a plate design’s wells',
    description:
      'Replaces the wells of a design. `p_wells` is a JSON array of `{ wellCode, role, sampleId, sampleLabel, concentration, concentrationUnit, volumeUl }`. Returns the design. Sends `plate_design.updated`.',
    arguments: [
      {
        name: 'p_design_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_wells',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_validation',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'archive_plate_design',
    rpc: 'archive_plate_design',
    label: 'Archive a plate design',
    description:
      'Archives a design so it no longer shows in lists. Returns the design. Sends `plate_design.updated`.',
    arguments: [
      {
        name: 'p_design_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'save_analysis_view',
    rpc: 'save_analysis_view',
    label: 'Save an analysis view',
    description:
      'Creates a view (leave `p_id` out) or saves a new version of one you own. `p_charts` is a JSON list of one to eight chart specifications and `p_source_revisions` the data versions it was made from, so the view can be reproduced. Returns the view. Sends `analysis_view.created` or `analysis_view.updated`.',
    arguments: [
      {
        name: 'p_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_charts',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_revisions',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_export_settings',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'delete_analysis_view',
    rpc: 'delete_analysis_view',
    label: 'Delete an analysis view',
    description:
      'Deletes a view you own. A view a notebook cites cannot be deleted. Sends `analysis_view.deleted`.',
    arguments: [
      {
        name: 'p_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_analysis_definition',
    rpc: 'delete_analysis_definition',
    label: 'Delete an analysis definition',
    description: 'Deletes a definition you own.',
    arguments: [
      {
        name: 'p_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_instrument',
    rpc: 'create_instrument',
    label: 'Add an instrument',
    description:
      'Add an instrument to the workspace. Needs the right to manage instruments.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_instrument_type',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_model',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_serial_number',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_vendor',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_location',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_instrument_retired',
    rpc: 'set_instrument_retired',
    label: 'Retire an instrument, or bring it back',
    description:
      'A retired instrument cannot be booked or used for new runs; its history stays.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_retired',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_instrument_calibration',
    rpc: 'record_instrument_calibration',
    label: 'Record a calibration',
    description:
      'Record that an instrument was calibrated and when the next calibration is due.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_performed_at',
        type: 'timestamptz',
        required: true,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_instrument_qualification',
    rpc: 'set_instrument_qualification',
    label: 'Qualify a person on an instrument',
    description:
      'Say a person may use an instrument until a date. Needs the right to manage instruments.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_valid_until',
        type: 'timestamptz',
        required: true,
        nullable: false,
      },
      {
        name: 'p_qualified_for',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'revoke_instrument_qualification',
    rpc: 'revoke_instrument_qualification',
    label: 'Take away a qualification',
    description: 'End a person’s qualification on an instrument.',
    arguments: [
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_booking',
    rpc: 'create_booking',
    label: 'Book an instrument',
    description:
      'Book an instrument or room for a time, as the person the pipeline runs as. Its booking rules and training checks apply.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_resource_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_starts_at',
        type: 'timestamptz',
        required: true,
        nullable: false,
      },
      {
        name: 'p_ends_at',
        type: 'timestamptz',
        required: true,
        nullable: false,
      },
      {
        name: 'p_timezone',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_linked_experiment_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'cancel_booking',
    rpc: 'cancel_booking',
    label: 'Cancel a booking',
    description: 'Cancel a booking; it stays on record.',
    arguments: [
      {
        name: 'p_booking_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_instrument_run',
    rpc: 'create_instrument_run',
    label: 'Start recording an instrument run',
    description: 'Record a new run on an instrument, waiting to start.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_run_identifier',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_instrument_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_protocol_name',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_plate_format',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_operator',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'start_instrument_run',
    rpc: 'start_instrument_run',
    label: 'Mark an instrument run as running',
    description: 'Move a queued instrument run to running.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'complete_instrument_run',
    rpc: 'complete_instrument_run',
    label: 'Mark an instrument run as completed',
    description:
      'Finish an instrument run. Pipelines that start when a run completes will run.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'fail_instrument_run',
    rpc: 'fail_instrument_run',
    label: 'Mark an instrument run as failed',
    description: 'End an instrument run as failed, with what went wrong.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_error_message',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'link_run_record',
    rpc: 'link_run_record',
    label: 'Link a run to an experiment',
    description: 'Say which experiment or record an instrument run belongs to.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_linked_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_link_type',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'quarantine_sample',
    rpc: 'quarantine_sample',
    label: 'Quarantine a sample',
    description:
      'Holds a sample back from use while its quality is looked into.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'dispose_sample',
    rpc: 'dispose_sample',
    label: 'Dispose of a sample',
    description: 'Records that a sample was thrown away, and why.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'withdraw_sample',
    rpc: 'withdraw_sample',
    label: 'Take a portion of a sample for an experiment',
    description:
      'Takes a quantity out of a sample for an experiment, and can make a new sample for the portion.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_purpose_experiment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_new_container',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'aliquot_sample',
    rpc: 'aliquot_sample',
    label: 'Split a sample into portions',
    description:
      'Makes several smaller samples from one and takes the total out of the source.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_count',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity_each',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_purpose_experiment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_new_container',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'pool_samples',
    rpc: 'pool_samples',
    label: 'Pool samples',
    description:
      'Combines samples into a new pooled sample for an experiment and records where each part came from.',
    arguments: [
      {
        name: 'p_sources',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_purpose_experiment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_new_container',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_sample_reservation',
    rpc: 'create_sample_reservation',
    label: 'Hold part of a sample for an experiment',
    description: 'Sets aside a quantity so nobody else uses it.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_experiment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_planned',
        type: 'boolean',
        required: false,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'cancel_sample_reservation',
    rpc: 'cancel_sample_reservation',
    label: 'Cancel a sample reservation',
    description: 'Gives the held quantity back to the sample.',
    arguments: [
      {
        name: 'p_reservation_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'record_sample_measurement',
    rpc: 'record_sample_measurement',
    label: 'Record a measurement on a sample',
    description: 'Adds a measured value, such as a concentration, to a sample.',
    arguments: [
      {
        name: 'p_sample_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_value',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_method',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_measured_at',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'move_sample_to_position',
    rpc: 'move_sample_to_position',
    label: 'Put a sample in a box position',
    description:
      'Places a sample in an empty box position, taking it out of the one it was in.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_to_position_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'remove_sample_from_position',
    rpc: 'remove_sample_from_position',
    label: 'Take a sample out of its box position',
    description: 'Frees the box position the sample is in.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_position_status',
    rpc: 'set_position_status',
    label: 'Mark a box position available, quarantined or missing',
    description: 'Changes the status of a box position that holds no sample.',
    arguments: [
      {
        name: 'p_position_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_storage_location',
    rpc: 'create_storage_location',
    label: 'Add a storage location',
    description:
      'Adds a site, room, freezer, shelf or rack to the storage tree.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_level',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parent_location_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_code',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_unit_type',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_temperature_min_c',
        type: 'numeric',
        required: false,
        nullable: true,
      },
      {
        name: 'p_temperature_max_c',
        type: 'numeric',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_agent_action_policy',
    rpc: 'set_agent_action_policy',
    label: 'Set what agents may do',
    description:
      'Sets one action to `auto` (runs straight away), `ask` (waits for a person) or `never`, for everyone, one role or one service credential; `default` removes the setting. Signing, submitting for review, amending, locking and deleting are always Never, and changes to agent permissions can never be Auto. Needs AI settings access. With a token or in a pipeline it can only tighten; to loosen, ask with `request_agent_action` and a person approves it in the app. Returns the setting. Sends `agent.policy.changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_action_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_level',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_subject_kind',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_role',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_credential_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_agent_definition_enabled',
    rpc: 'set_agent_definition_enabled',
    label: 'Switch an agent on or off',
    description:
      'Switches one of the agents on the Agents page on or off. Its owner, an admin or a steward can. With a token or in a pipeline it can only tighten; to loosen, ask with `request_agent_action` and a person approves it in the app. Returns the agent. Sends `agent.enabled` or `agent.disabled`.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'disable_agent_operation_policy',
    rpc: 'disable_agent_operation_policy',
    label: 'Turn off an agent operation policy',
    description:
      'Stops one service credential running one kind of draft on its own. From then on its drafts wait for a person. Needs a workspace admin or steward; works from a personal token or a pipeline too, since it only tightens. Turning one on needs a signature in the app. Returns the policy. Sends `agent.operation_policy.disabled`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_policy_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'request_agent_action',
    rpc: 'request_agent_action',
    label: 'Ask a person to approve an agent action',
    description:
      'Records an action for a person to approve, such as giving agents more room. What happens next depends on the setting for that action: refused (Never), waiting for a person (Ask) or ready to run (Auto). Changes to agent permissions always wait for someone who manages the AI settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_action_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_arguments',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_summary',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_provenance',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
    ],
  },
  {
    operation: 'set_lab_watcher',
    rpc: 'set_lab_watcher',
    label: 'Turn a lab watcher on or off',
    description:
      'Sets a watcher: its kind, whether it is on, how often it looks, an optional project and its settings. Returns the watcher.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_schedule',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_params',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'run_lab_watcher',
    rpc: 'run_lab_watcher',
    label: 'Run a lab watcher now',
    description:
      'Looks straight away instead of waiting for the schedule. Returns how many new findings were made.',
    arguments: [
      {
        name: 'p_watcher_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_watcher_finding_status',
    rpc: 'set_watcher_finding_status',
    label: 'Dismiss or snooze a watcher finding',
    description:
      '`dismiss`, `snooze` (with a time in the future) or `reopen`. Returns the finding.',
    arguments: [
      {
        name: 'p_finding_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_action',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_until',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'save_ai_preference',
    rpc: 'save_ai_preference',
    label: 'Remember an AI preference',
    description:
      'Saves one short note about how things are done, such as "96-well plates: blanks in column 12", which the assistant reads before it plans. Up to 300 characters and 25 per scope. A personal preference is yours alone. A lab preference (`workspace`) is for everyone and needs AI settings (manage) and a person in the app: a token or a pipeline is refused. Returns the preference. Sends `ai.preference.saved`.',
    arguments: [
      {
        name: 'p_body',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_scope',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_topic',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_ai_preference',
    rpc: 'update_ai_preference',
    label: 'Change an AI preference',
    description:
      'Rewrites the text and topic of a saved preference. A personal preference is yours alone. A lab preference (`workspace`) is for everyone and needs AI settings (manage) and a person in the app: a token or a pipeline is refused. Returns the preference. Sends `ai.preference.updated`.',
    arguments: [
      {
        name: 'p_preference_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_body',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_topic',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'delete_ai_preference',
    rpc: 'delete_ai_preference',
    label: 'Forget an AI preference',
    description:
      'Removes a saved preference; the assistant stops following it. A personal preference is yours alone. A lab preference (`workspace`) is for everyone and needs AI settings (manage) and a person in the app: a token or a pipeline is refused. Returns the preference that was removed. Sends `ai.preference.deleted`.',
    arguments: [
      {
        name: 'p_preference_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'undo_ai_change_set',
    rpc: 'undo_ai_change_set',
    label: 'Undo what the assistant changed',
    description:
      'Puts back everything the set changed, all or nothing: records and projects it made are archived, bookings cancelled, blocks it added removed and fields it edited restored. If anything is blocked nothing is touched and `done` is false with the preview. Each thing runs as you, so your permissions apply and each writes its own audit entry. Needs a personal token. Sends `assistant.changes.undone`.',
    arguments: [
      {
        name: 'p_set_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_backup_settings',
    rpc: 'set_backup_settings',
    label: 'Change the backup schedule',
    description:
      'Sets whether the server backs the workspace up by itself, how often (`daily` or `weekly`) and how many good copies to keep (1 to 90). Needs to manage Backups and export. Returns the settings. Sends `workspace.backup.settings_changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_frequency',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_keep_count',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'request_backup',
    rpc: 'request_backup',
    label: 'Back up now',
    description:
      'Asks the server to make a backup now, the same archive as the schedule makes, sent to wherever backups go. The server picks the request up within a minute; read `get_backup_status` for the result. Needs to manage Backups and export. Returns `{ requested, alreadyWaiting }`. Sends `workspace.backup.succeeded` or `workspace.backup.failed` when it ends.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
    ],
  },
  {
    operation: 'open_dataset_in_sheet',
    rpc: 'open_dataset_in_sheet',
    label: 'Open a dataset in a sheet',
    description:
      'Makes a new sheet that shows every column and row of a dataset, and puts it in a notebook when you name one. No steward-made sheet definition is needed: the columns come from the dataset itself. Returns `{ instance, definitionVersionId, block }`; `block` is the notebook block when a notebook was named.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_notebook_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_after_block_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_dataset_schema_definition',
    rpc: 'create_dataset_schema_definition',
    label: 'Create a measurement table',
    description:
      'Creates a measurement table (the columns a dataset is made of) with a first draft version holding `p_fields`. `p_key` is lower case letters, digits and _, unique in the workspace. Publish the draft with `publish_dataset_schema_version` before datasets use it. Returns `{ schema_definition_id, schema_version_id }`. Sends `measurement_table.created` and `measurement_table.version.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_dataset_schema_subtype',
    rpc: 'create_dataset_schema_subtype',
    label: 'Create a measurement table that extends another',
    description:
      'Creates a measurement table under `p_parent_id`: it starts with every field of its parent and adds its own. Returns `{ schema_definition_id, schema_version_id }`. Sends `measurement_table.created`.',
    arguments: [
      {
        name: 'p_parent_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_dataset_structure_from_file',
    rpc: 'create_dataset_structure_from_file',
    label: 'Make a dataset structure from a file’s columns',
    description:
      'Makes and publishes a measurement table straight from the columns of a file, the way the import page does on a first import. Each field is `{ key, label, logical_type }` with `logical_type` one of `text`, `integer`, `decimal`, `boolean`, `date`, `timestamp`. Needs dataset work access, not schema editing. Returns the table and its published version.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_next_dataset_schema_version',
    rpc: 'create_next_dataset_schema_version',
    label: 'Start a new version of a measurement table',
    description:
      'Starts a draft version from the latest one, with the same fields, to change and publish. Returns `{ schema_version_id, version }`. Sends `measurement_table.version.created`.',
    arguments: [
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'replace_dataset_schema_version_fields',
    rpc: 'replace_dataset_schema_version_fields',
    label: 'Change the fields of a draft measurement table',
    description:
      'Replaces every field of a draft version with `p_fields`. Only drafts change; a draft waiting for approval is locked. `p_expected_revision` refuses the change if someone else changed the draft since you read it. Returns the version. Sends `measurement_table.version.updated`.',
    arguments: [
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'publish_dataset_schema_version',
    rpc: 'publish_dataset_schema_version',
    label: 'Publish a measurement table version',
    description:
      'Publishes a draft version so datasets can use it; the version before it is superseded. Refused while the workspace asks for an approval and none has been given. Returns the version. Sends `measurement_table.version.published`.',
    arguments: [
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_dataset_schema_version',
    rpc: 'delete_dataset_schema_version',
    label: 'Discard a draft measurement table version',
    description:
      'Discards a draft version that was never published. Published versions are kept for good. Sends `measurement_table.version.deleted`.',
    arguments: [
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retire_dataset_schema_definition',
    rpc: 'retire_dataset_schema_definition',
    label: 'Retire a measurement table',
    description:
      'Stops new datasets from using a measurement table. Datasets that use it keep their data and can still be read. Undo with `restore_dataset_schema_definition`. Returns the table. Sends `measurement_table.retired`.',
    arguments: [
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'restore_dataset_schema_definition',
    rpc: 'restore_dataset_schema_definition',
    label: 'Bring back a retired measurement table',
    description:
      'Brings a retired measurement table back: active when it has a published version, otherwise a draft. Returns the table. Sends `measurement_table.restored`.',
    arguments: [
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'reparent_dataset_schema',
    rpc: 'reparent_dataset_schema',
    label: 'Move a measurement table under another',
    description:
      'Makes a measurement table extend `p_parent_id`, or no table when it is null. Its draft picks up the parent’s fields. Returns the table. Sends `measurement_table.updated`.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parent_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'apply_dataset_schema_evolution',
    rpc: 'apply_dataset_schema_evolution',
    label: 'Change a published measurement table',
    description:
      'Makes and publishes the next version from `p_fields` in one step, when the preview says it is safe. `p_idempotency_key` makes a retry return the first answer. Returns the preview and the published version.',
    arguments: [
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'apply_dataset_model_upgrade',
    rpc: 'apply_dataset_model_upgrade',
    label: 'Move a dataset to a newer measurement table',
    description:
      'Moves a dataset to `p_target_version_id` of its measurement table, carrying its values across. `p_expected_revision` is the dataset revision you previewed. Needs schema editing. Sends `dataset.updated`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'keep_dataset_version',
    rpc: 'keep_dataset_version',
    label: 'Keep a dataset snapshot',
    description:
      'Keeps a snapshot for the workspace’s retention period, with a reason, so it is not pruned. Returns the snapshot. Sends `dataset.version.kept`.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'flag_dataset_value',
    rpc: 'flag_dataset_value',
    label: 'Flag a value',
    description:
      'Flags one value in a dataset: `p_kind` is `out_of_range`, `missing_unit`, `above_curve` or `high_cv`, with a reason (up to 200 characters) and an optional comment. Returns the flag. Sends `dataset.value.flagged`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_row_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_comment',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'clear_dataset_value_flag',
    rpc: 'clear_dataset_value_flag',
    label: 'Clear a flag',
    description:
      'Clears an open flag, with an optional reason. Returns the flag. Sends `dataset.value.flag_cleared`.',
    arguments: [
      {
        name: 'p_flag_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'recompute_dataset_system_flags',
    rpc: 'recompute_dataset_system_flags',
    label: 'Check a dataset’s values again',
    description:
      'Runs the automatic checks (range, units, replicate CV) over every row again, opening and clearing system flags to match. Returns how many rows it checked.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_dataset_column_unit',
    rpc: 'set_dataset_column_unit',
    label: 'Set a column’s unit',
    description:
      'Sets the unit of one field of a dataset (by `p_field_key`) with a reason. The dataset moves to a new measurement table version with that unit, and `missing_unit` flags on the column clear. Needs publishing rights. Sends `dataset.updated`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_dataset_intended_use',
    rpc: 'set_dataset_intended_use',
    label: 'Set what a dataset is for',
    description:
      'Sets what a dataset is for: `exploratory_research`, `controlled_development` or `regulated_record`, with a reason. Regulated datasets only take approved parsers. Needs publishing rights. Returns the dataset. Sends `dataset.updated`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_intended_use',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'plan_dataset_row',
    rpc: 'plan_dataset_row',
    label: 'Plan a row',
    description:
      'Adds a row that is waiting for its measurement, optionally with when it is due (`p_scheduled_at`) and a key to find it by (`p_planned_key`, such as a sample or timepoint). Committing values to it later records it. Returns the row. Sends `dataset.updated`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_scheduled_at',
        type: 'timestamptz',
        required: false,
        nullable: true,
      },
      {
        name: 'p_planned_key',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'commit_dataset_row_batch_atomic',
    rpc: 'commit_dataset_row_batch_atomic',
    label: 'Commit a large batch of rows',
    description:
      'Commits more rows than `commit_dataset_row_batch` takes at once (it splits them into chunks) and keeps the whole batch or none of it. `p_expected_dataset_revision` refuses the commit if the dataset changed since; `p_idempotency_key` makes a retry return the first answer. Sends `dataset.updated`.',
    arguments: [
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_dataset_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_rows',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
    ],
  },
  {
    operation: 'add_dataset_import_file',
    rpc: 'add_dataset_import_file',
    label: 'Add a file to import',
    description:
      'Takes a file you uploaded with the files API (`p_file_id`) as a file to import: `p_format` is `csv`, `tsv`, `xlsx` or `json`, and `p_dataset_id` the dataset it is for, if you know. Returns the import file. Sends `import.file.added`.',
    arguments: [
      {
        name: 'p_file_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_format',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'record_intake_failure',
    rpc: 'record_intake_failure',
    label: 'Report a file that could not be brought in',
    description:
      'Records that a connector could not bring a file in, with a short `p_code` and a `p_message` for people. The same file failing again adds an attempt instead of a new problem. `p_source` is `agent` (a connector) or `upload`. Returns the problem. Sends `intake.failed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_connector_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_file_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_code',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_message',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_file_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_checksum',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_byte_size',
        type: 'bigint',
        required: false,
        nullable: true,
      },
      {
        name: 'p_parser_key',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_target',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_connector_run_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'resolve_intake_failure',
    rpc: 'resolve_intake_failure',
    label: 'Close an intake problem',
    description:
      'Closes an open intake problem: `p_resolution` is `resolved` (it came in after all, with the connector run that did it as `p_run_id`) or `dismissed`. Returns the problem. Sends `intake.resolved`.',
    arguments: [
      {
        name: 'p_failure_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_resolution',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'resolve_intake_failures_for_file',
    rpc: 'resolve_intake_failures_for_file',
    label: 'Close the problems for a file that came in',
    description:
      'Marks every open problem a connector had with the file of this checksum as resolved by connector run `p_run_id`. A connector calls it after a file finally comes in. Returns how many it closed. Sends `intake.resolved` for each.',
    arguments: [
      {
        name: 'p_connector_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_checksum',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'link_intake_dataset',
    rpc: 'link_intake_dataset',
    label: 'File a dataset from a connector',
    description:
      'Files a dataset a connector made: in project `p_project_id`, against instrument run `p_run_id` and its experiments, and records which connector run made it. Returns what it linked.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_connector_run_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'attach_instrument_raw_file',
    rpc: 'attach_instrument_raw_file',
    label: 'Attach a raw file to an instrument run',
    description:
      'Keeps a file you uploaded with the files API (`p_file_id`) as a raw file of instrument run `p_run_id`, as it came off the instrument. `p_ingestion_status` is `pending` (default), `complete`, `partial` or `failed`, with `p_error_detail`. Returns the raw file. Sends `instrument.raw_file.added`.',
    arguments: [
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_file_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_ingestion_status',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_error_detail',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'promote_calculation',
    rpc: 'promote_calculation',
    label: 'Promote a sheet calculation',
    description:
      'Moves calculation `p_calculation_id` of sheet `p_instance_id` to its sheet definition or to a draft of measurement table `p_schema_definition_id` (`p_target`). Returns what changed.',
    arguments: [
      {
        name: 'p_instance_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_calculation_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'request_column_promotion',
    rpc: 'request_column_promotion',
    label: 'Ask for a sheet column to be promoted',
    description:
      'Asks for column `p_field_id` of sheet `p_instance_id` to become a field of a measurement table or record type, with `p_reason`, when the workspace wants promotions approved. The approval is a person’s; once approved, `apply_column_promotion` makes the change. Returns the promotion.',
    arguments: [
      {
        name: 'p_instance_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
        server: 'idempotency',
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'apply_column_promotion',
    rpc: 'apply_column_promotion',
    label: 'Apply an approved column promotion',
    description:
      'Applies promotion `p_promotion_id` once it has been approved: the column joins the measurement table and its values move with it. `p_idempotency_key` (a uuid) makes a retry return the first result. Returns what changed.',
    arguments: [
      {
        name: 'p_promotion_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_idempotency_key',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_plate_snapshot',
    rpc: 'create_plate_snapshot',
    label: 'Keep a plate reading',
    description:
      'Keeps the wells of a plate read during instrument run `p_run_id`: `p_wells` maps well names to values, `p_plate_format` is the number of wells (`96` by default), with an optional cycle number and time. Returns the snapshot.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_wells',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_plate_format',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_cycle_number',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_captured_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_observation_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'start_experiment',
    rpc: 'start_experiment',
    label: 'Start an experiment',
    description:
      'Moves a planned experiment to running, optionally on a protocol version. The protocol must be one the project may use.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_protocol_version_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_experiment_status',
    rpc: 'set_experiment_status',
    label: 'Change an experiment’s status',
    description:
      'Moves an experiment to another status, such as on hold or complete. Some moves need a reason when the workspace asks for one.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'delete_experiment_draft',
    rpc: 'delete_experiment_draft',
    label: 'Delete a draft experiment',
    description:
      'Deletes a draft experiment that was never submitted. Only its author, or a workspace admin, may.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_experiment_decision',
    rpc: 'set_experiment_decision',
    label: 'Record what an experiment showed',
    description:
      'Records the outcome against the hypothesis: `supported`, `refuted` or `inconclusive`, with notes. Leave the decision out to clear it.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_decision',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_record_alias',
    rpc: 'add_record_alias',
    label: 'Add another name to a record',
    description:
      'Gives a record another name it can be found by, such as a supplier code or an old identifier. Returns the alias.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_alias',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'remove_record_alias',
    rpc: 'remove_record_alias',
    label: 'Remove another name from a record',
    description: 'Takes one of a record’s other names off it.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_alias',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_qc_check',
    rpc: 'record_qc_check',
    label: 'Record a QC check on a run',
    description:
      'Adds a quality check result to an instrument run: its name, `info`, `pass`, `warn` or `fail`, a message and any detail.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_check_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_check_type',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_message',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_detail',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_label_template_archived',
    rpc: 'set_label_template_archived',
    label: 'Archive or restore a label template',
    description:
      'Stops a label template being offered when printing, or brings it back.',
    arguments: [
      {
        name: 'p_template_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_archived',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'query_measurement_table_rows',
    rpc: 'query_measurement_table_rows',
    label: 'Read one kind of result across datasets',
    description:
      'One read for the rows of a measurement table across all the datasets you can open, live or pinned to snapshots, with the dataset and snapshot each row came from. Values are keyed by the column keys of the table’s latest published version; datasets still on an older version line up by field, and a column a dataset did not have reads as missing. `p_query` may hold `mode` (`live`, the default, or `latest_snapshot`, which leaves out and reports datasets with no snapshot), `datasets` (only these dataset ids), `pins` (`{ dataset id: dataset version id }`, read that snapshot whatever the mode), `includeSubtypes` (default true), `recordId` (only rows that link to this record in any link column), `filters` (up to eight `{ field, operator, value }`, `field` a column key or field id, `operator` `eq`, `gt`, `gte`, `lt` or `lte`) and `sort` (`{ field, direction }`). `p_limit` is 1 to 1000 (default 200). Returns `{ tableId, tableKey, columns, sources, skipped, totalCount, hasMore, rows }`; each row has `rowId`, `datasetId`, `datasetDisplayId`, `datasetName`, `datasetVersionId`, `snapshotLabel`, `live`, `datasetRevision` and `values`.',
    arguments: [
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_query',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_limit',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_offset',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_record_comment',
    rpc: 'create_record_comment',
    label: 'Comment on a notebook',
    description:
      'Starts a comment thread on a notebook or on one block of it. `p_target_kind` is `record` or `block` and `p_target` names the block. Returns the comment.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_body',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_mentions',
        type: 'text[]',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'reply_to_comment',
    rpc: 'reply_to_comment',
    label: 'Reply to a comment',
    description: 'Adds a reply to a comment thread. Returns the reply.',
    arguments: [
      {
        name: 'p_parent_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_body',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_mentions',
        type: 'text[]',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'resolve_comment_thread',
    rpc: 'resolve_comment_thread',
    label: 'Resolve a comment thread',
    description: 'Marks a comment thread as resolved. Returns the thread.',
    arguments: [
      {
        name: 'p_comment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'reopen_comment_thread',
    rpc: 'reopen_comment_thread',
    label: 'Reopen a comment thread',
    description: 'Opens a resolved comment thread again. Returns the thread.',
    arguments: [
      {
        name: 'p_comment_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'quarantine_file',
    rpc: 'quarantine_file',
    label: 'Quarantine a file',
    description:
      'Takes a file out of use, for example after a virus warning. A quarantined file cannot be downloaded until it is restored. Returns the file.',
    arguments: [
      {
        name: 'p_file_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'restore_file',
    rpc: 'restore_file',
    label: 'Restore a file',
    description: 'Brings a quarantined file back into use. Returns the file.',
    arguments: [
      {
        name: 'p_file_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_file',
    rpc: 'delete_file',
    label: 'Delete a file',
    description:
      'Marks a file deleted. The bytes are kept for the retention period and a deleted file can be restored. Returns the file.',
    arguments: [
      {
        name: 'p_file_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_protocol_version',
    rpc: 'create_protocol_version',
    label: 'Start a new protocol version',
    description:
      'Freezes the protocol as it is now into a new draft version, with a summary of what changed. Returns the version.',
    arguments: [
      {
        name: 'p_protocol_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_change_summary',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_protocol_version_status',
    rpc: 'set_protocol_version_status',
    label: 'Change a protocol version’s status',
    description:
      'Moves a version between `draft`, `in_review`, `effective`, `superseded` and `retired`. A version cannot become effective until its approvals are in; the database refuses it. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_status',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_effective_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'confirm_protocol_version_current',
    rpc: 'confirm_protocol_version_current',
    label: 'Confirm a protocol version is still current',
    description:
      'Records that an effective version was reviewed and is still right, and when the next review is due. Needs the right to edit schemas. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_next_review_due_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'assign_protocol_training',
    rpc: 'assign_protocol_training',
    label: 'Give someone a protocol to train on',
    description:
      'Asks a person to be trained on a protocol, with an optional due date. Returns the assignment.',
    arguments: [
      {
        name: 'p_protocol_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'unassign_protocol_training',
    rpc: 'unassign_protocol_training',
    label: 'Take someone off a protocol’s training',
    description: 'Removes a person from a protocol’s training list.',
    arguments: [
      {
        name: 'p_protocol_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_protocol_trained',
    rpc: 'record_protocol_trained',
    label: 'Record someone as trained on a protocol',
    description:
      'Records that a person was trained on a version of a protocol, by the person who trained them. Returns the record.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_notes',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_protocol_deviation_reason',
    rpc: 'record_protocol_deviation_reason',
    label: 'Give the reason for a protocol deviation',
    description:
      'Records why a step was done differently from the protocol. Returns the deviation.',
    arguments: [
      {
        name: 'p_deviation_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'submit_approval_request',
    rpc: 'submit_approval_request',
    label: 'Ask for an approval',
    description:
      'Asks people in the named roles to approve something, such as a dataset schema version. Deciding it stays with them in the app. Returns the request.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_object_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_object_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_required_approver_roles',
        type: 'text[]',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_require_independence',
        type: 'boolean',
        required: false,
        nullable: false,
      },
      {
        name: 'p_required_approvals',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_object_revision',
        type: 'bigint',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'withdraw_approval_request',
    rpc: 'withdraw_approval_request',
    label: 'Withdraw an approval request',
    description:
      'Takes back a request that is still waiting. Returns the request.',
    arguments: [
      {
        name: 'p_request_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'revoke_user_session',
    rpc: 'revoke_user_session',
    label: 'Sign a session out',
    description:
      'Ends one open session of a member of this workspace. Needs members access.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_session_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'change_member_role',
    rpc: 'change_member_role',
    label: 'Change a member’s role',
    description:
      'Gives a member a new role. A client viewer needs a client; no one else may have one. Only an admin changes an owner, you cannot change your own role and the last owner cannot be demoted. Needs members access. Returns the membership. Sends `member.role_changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_new_role',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_client_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'suspend_member',
    rpc: 'suspend_member',
    label: 'Suspend a member',
    description:
      'Switches a member off without removing them or their work. Not yourself, and not the last owner. Needs members access. Sends `member.suspended`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'reinstate_member',
    rpc: 'reinstate_member',
    label: 'Reinstate a member',
    description:
      'Lifts a suspension. Needs members access. Sends `member.reinstated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'remove_member',
    rpc: 'remove_member',
    label: 'Remove a member',
    description:
      'Takes a person out of the workspace. Their work stays. Not yourself, and not the last owner. Needs members access. Sends `member.removed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_member_username',
    rpc: 'set_member_username',
    label: 'Set a member’s username',
    description:
      'A username is 3 to 40 letters, numbers, dots, dashes or underscores, and unique in the workspace. Leave it out to clear it. Needs members access. Returns the membership.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_username',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_invitation',
    rpc: 'create_invitation',
    label: 'Invite someone',
    description:
      'Makes an invitation for an email address with a role, optionally for a client (client viewers) and with projects the person joins on accepting: `[{ "project_id": "…", "access_level": "viewer" }]`. Returns the invitation and its one-time `token`; the link is `/accept-invitation?token=<token>`. The token is shown once and never stored, so keep it or reissue. Needs members access. Sends `workspace.invitation.created`. In a pipeline the token is left out of the step output.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_email',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_role',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_expires_after_days',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_client_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_project_grants',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
    omitFromResult: ['token'],
  },
  {
    operation: 'reissue_invitation',
    rpc: 'reissue_invitation',
    label: 'Send an invitation again',
    description:
      'Replaces the link of a pending or expired invitation; the old link stops working. Returns the invitation and its new one-time `token`. Needs members access. In a pipeline the token is left out of the step output.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_invitation_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expires_after_days',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
    omitFromResult: ['token'],
  },
  {
    operation: 'revoke_invitation',
    rpc: 'revoke_invitation',
    label: 'Withdraw an invitation',
    description:
      'Stops a pending invitation being accepted. Needs members access. Returns the invitation.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_invitation_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_project_access_defaults',
    rpc: 'set_project_access_defaults',
    label: 'Set the project access defaults',
    description:
      'Names the group whose members can view every project (null for none). Needs access to manage project settings.',
    arguments: [
      {
        name: 'p_qa_view_group_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'grant_project_access',
    rpc: 'grant_project_access',
    label: 'Give someone access to a project',
    description:
      'Adds a person to a project at an access level, with an optional project role (`lead`, `scientist`, `default_reviewer` or `oversight`). Needs to be project lead or an admin. Returns the access rule. Sends `project.access.granted` or `project.access.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_access_level',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_project_role',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'revoke_project_access',
    rpc: 'revoke_project_access',
    label: 'Take someone off a project',
    description:
      'Removes a person’s access rule from a project. Needs to be project lead or an admin. Sends `project.access.revoked`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_project_member',
    rpc: 'set_project_member',
    label: 'Set a person’s access level on a project',
    description:
      'Gives a person one access level on a project, replacing what they had. Returns the access rule.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_access_level',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'remove_project_member',
    rpc: 'remove_project_member',
    label: 'Remove a person from a project',
    description: 'Removes every access rule a person has on the project.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_project_access_rule',
    rpc: 'set_project_access_rule',
    label: 'Set a project access rule',
    description:
      'Gives a person (`p_user_id`) or a group (`p_group_id`) exactly the permissions named. Needs to be project lead or an admin. Returns the access rule.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_group_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_can_view',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_can_edit',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_can_review',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_client_portal',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_can_manage',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'remove_project_access_rule',
    rpc: 'remove_project_access_rule',
    label: 'Remove a project access rule',
    description: 'Removes one rule by its id.',
    arguments: [
      {
        name: 'p_rule_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_project_settings',
    rpc: 'update_project_settings',
    label: 'Change a project’s rules',
    description:
      'Whether the project needs an effective protocol, an independent reviewer, and shares approved work with its client automatically. Leave out what stays. Returns the project.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_require_effective_protocol',
        type: 'boolean',
        required: false,
        nullable: true,
      },
      {
        name: 'p_require_independent_reviewer',
        type: 'boolean',
        required: false,
        nullable: true,
      },
      {
        name: 'p_auto_share_to_client',
        type: 'boolean',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'request_project_edit_access',
    rpc: 'request_project_edit_access',
    label: 'Ask for edit access to a project',
    description:
      'Asks the project’s leads for edit access, with a reason. Returns the request. Sends `project.access.requested`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'decide_project_access_request',
    rpc: 'decide_project_access_request',
    label: 'Decide a request for edit access',
    description:
      'Approving gives the person edit access. Needs to be project lead or an admin. Sends `project.access.request_decided`.',
    arguments: [
      {
        name: 'p_request_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_approve',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_workspace_group',
    rpc: 'create_workspace_group',
    label: 'Make a group',
    description:
      'Makes an empty group, which can then be given access to projects. Needs members access. Returns the group. Sends `workspace.group.created`.',
    arguments: [
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_workspace_group',
    rpc: 'delete_workspace_group',
    label: 'Delete a group',
    description:
      'Deletes the group and the access rules that named it. Needs members access. Sends `workspace.group.deleted`.',
    arguments: [
      {
        name: 'p_group_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_workspace_group_member',
    rpc: 'set_workspace_group_member',
    label: 'Add or remove a group member',
    description:
      'Needs members access. Sends `workspace.group.member_added` or `workspace.group.member_removed`.',
    arguments: [
      {
        name: 'p_group_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_is_member',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_name',
    rpc: 'update_workspace_name',
    label: 'Rename the workspace',
    description:
      'Needs access to manage General settings. Returns the workspace. Sends `workspace.renamed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_general',
    rpc: 'update_workspace_general',
    label: 'Change the general settings',
    description:
      'Site, time zone, date format and number format; leave out what stays. Needs access to manage General settings. Returns the settings. Sends `workspace.settings.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_site',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_timezone',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_date_format',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_number_format',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_workspace_settings',
    rpc: 'update_workspace_settings',
    label: 'Change the workspace rules',
    description:
      'Registration mode, the review workflow, the signature policy, audit retention, editing rules and integration settings; leave out what stays. Needs the matching settings access. Returns the settings. Sends `workspace.settings.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_registration_mode',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_review_workflow_enabled',
        type: 'boolean',
        required: false,
        nullable: true,
      },
      {
        name: 'p_review_workflow_config',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_signature_policy',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_audit_retention_days',
        type: 'integer',
        required: false,
        nullable: true,
      },
      {
        name: 'p_integration_settings',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_require_change_reason',
        type: 'boolean',
        required: false,
        nullable: true,
      },
      {
        name: 'p_lock_on_sign',
        type: 'boolean',
        required: false,
        nullable: true,
      },
      {
        name: 'p_allow_offline_editing',
        type: 'boolean',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_workspace_id_prefixes',
    rpc: 'update_workspace_id_prefixes',
    label: 'Change the identifier prefixes',
    description:
      'A JSON object of kind to prefix, such as `{ "experiment": "EXP" }`. Needs General settings access. Returns the settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_prefixes',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_publication_policy',
    rpc: 'update_workspace_publication_policy',
    label: 'Require approval to publish',
    description: 'Returns the settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_required',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_data_access_roles',
    rpc: 'update_workspace_data_access_roles',
    label: 'Choose who has data access',
    description:
      'The roles that see keys, API routes and database names and can make a read-only SQL login (never `client_viewer`). Returns the settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_roles',
        type: 'text[]',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_ai_settings',
    rpc: 'update_workspace_ai_settings',
    label: 'Change the AI settings',
    description:
      'Switch AI on or off, the provider profile and model, whether prompts may leave the install, and the limits per call. Needs AI settings access. Returns the settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_provider_profile',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_model',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_cloud_egress_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_max_tokens',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_max_cost',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_workspace_ai_feature_flags',
    rpc: 'update_workspace_ai_feature_flags',
    label: 'Change what agents may use',
    description:
      'A JSON object of switches: `assistant`, `mcp_read`, `mcp_draft`, `mcp_workflow`, `mcp_admin_read`, `mcp_admin_propose`, `mcp_lab`. Needs AI settings access. Returns the settings.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_feature_flags',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_settings_access',
    rpc: 'set_settings_access',
    label: 'Set who can open a settings area',
    description:
      'The level (`none`, `view` or `manage`) a role has in one settings area. Needs a workspace admin. Returns the rule. Sends `workspace.settings_access.changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_area',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_role',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_level',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_client',
    rpc: 'create_client',
    label: 'Add a client',
    description:
      'The code (CL-001 and so on) is made for you. Needs to be able to write in the workspace. Returns the client. Sends `client.created`.',
    arguments: [
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'rename_client',
    rpc: 'rename_client',
    label: 'Rename a client',
    description: 'Returns the client. Sends `client.updated`.',
    arguments: [
      {
        name: 'p_client_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_client_archived',
    rpc: 'set_client_archived',
    label: 'Archive or restore a client',
    description:
      'Returns the client. Sends `client.archived` or `client.restored`.',
    arguments: [
      {
        name: 'p_client_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_archived',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'share_record_with_client',
    rpc: 'share_record_with_client',
    label: 'Share a record with a client',
    description:
      'Shows an approved record in the client’s portal. Returns the share. Sends `client.record_shared`.',
    arguments: [
      {
        name: 'p_client_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'unshare_record_with_client',
    rpc: 'unshare_record_with_client',
    label: 'Stop sharing a record with a client',
    description: 'Sends `client.record_unshared`.',
    arguments: [
      {
        name: 'p_client_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'post_client_portal_message',
    rpc: 'post_client_portal_message',
    label: 'Message a client',
    description:
      'Posts to the client (optionally about one project). A client viewer posts in their own portal. Returns the message. Sends `client.message_posted`.',
    arguments: [
      {
        name: 'p_client_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_body',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'save_pipeline_parameter_set',
    rpc: 'save_pipeline_parameter_set',
    label: 'Save a parameter set',
    description:
      'Makes a parameter set, or replaces the one with the same key. `p_parameters` is a list of `{name, type, required, default, description}`, judged as a pipeline judges its own. Pipelines include it by key; versions already saved keep the copy they took. Stewards, admins and owners. Returns the set. Sends `pipeline.parameter_set.created` or `pipeline.parameter_set.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parameters',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'convert_pipeline_to_standard',
    rpc: 'convert_pipeline_to_standard',
    label: 'Convert a Simple pipeline to Standard',
    description:
      'Turns a Simple pipeline (a recipe) into a Standard one (typed steps) and cannot be undone: the recipe goes and the steps it compiled to stay. The draft becomes Standard in place; with no draft the newest version is copied into a new Standard draft. The published version keeps running until the draft is published. Stewards, admins and owners. Returns the Standard draft version. Sends `pipeline.version.updated` or `pipeline.version.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'duplicate_pipeline_definition',
    rpc: 'duplicate_pipeline_definition',
    label: 'Duplicate a pipeline version as a new pipeline',
    description:
      'Makes a new pipeline from one version of another, in the mode that version was written in, starting as its first draft. Runs, starts and history stay with the original. `p_key` is letters, digits and `_`, unique in the workspace. Stewards, admins and owners. Returns the new pipeline. Sends `pipeline.created` and `pipeline.version.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'list_expiring_materials',
    rpc: 'list_expiring_materials',
    label: 'List the stock that expires soon',
    description:
      'Looks at the materials that expire within `p_days` days (not quarantined, expired, consumed or depleted) and leaves one Inbox item for a person with a line for each lot, soonest first, with no limit on how many. Leaves nothing when nothing expires. Stewards and anyone who can edit in the workspace. Returns `{ count, created, inboxItemId }`. Sends `pipeline.inbox_item.created` when it leaves an item.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_days',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_inbox_item',
    rpc: 'create_inbox_item',
    label: 'Leave an Inbox item for someone',
    description:
      'Puts an item in a person’s Inbox: a task to do or a snapshot to look at. Give the dataset or snapshot it is about, if it is about one, and a due time if there is one. It shows until they open it. Stewards and anyone who can edit in the workspace. Returns the item. Sends `pipeline.inbox_item.created`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_user_id',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_body',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_dataset_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_dataset_version_id',
        type: 'uuid',
        required: false,
        nullable: false,
      },
      {
        name: 'p_due_at',
        type: 'timestamptz',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'run_pipeline_version',
    rpc: 'run_pipeline_version',
    label: 'Run a pipeline version',
    description:
      'Starts a run of one exact published version, as the person the token belongs to, so a script that tested version 4 runs version 4 even after a newer one is published. `p_parameters` sets the pipeline’s parameters and `p_input_versions` maps each input name to the dataset version to read. Returns the run straight away; follow it on `pipeline_runs`. Sends `pipeline.run.created`, then `pipeline.run.succeeded` or `pipeline.run.failed`.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parameters',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_input_versions',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retry_pipeline_run',
    rpc: 'retry_pipeline_run',
    label: 'Retry a pipeline run',
    description:
      'Runs a failed or cancelled run again, on the same version with the same parameters and inputs, as the Retry button does. The new run points back at the old one (`retry_of_run_id`). Returns the new run. Sends `pipeline.run.created`.',
    arguments: [
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'cancel_pipeline_run',
    rpc: 'cancel_pipeline_run',
    label: 'Cancel a pipeline run',
    description:
      'Stops a running run. The person who started it, or a steward, admin or owner, can cancel it. Returns the run. Sends `pipeline.run.cancelled`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_pipeline_schedule',
    rpc: 'update_pipeline_schedule',
    label: 'Change a pipeline schedule',
    description:
      'Changes when a schedule runs (`p_kind` and `p_spec`, as for `create_pipeline_schedule`) or switches it off and on (`p_enabled`). Leave a field out to keep it. Returns the schedule. Sends `pipeline.schedule.updated`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_schedule_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_kind',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_spec',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'link_plate_run',
    rpc: 'link_plate_run',
    label: 'Add a plate run to an experiment',
    description:
      'Attaches a plate run to an experiment, moves it to another, or detaches it when no experiment is given. The run takes the experiment’s project. Show it in the notebook with `insert_block` and the block type `plate_run` (payload `{ "runId": "<id>" }`). Returns the run. Sends `plate_run.linked` or `plate_run.unlinked`.',
    arguments: [
      {
        name: 'p_plate_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_record_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_step_plate_run',
    rpc: 'add_step_plate_run',
    label: 'Put a plate run in a protocol step',
    description:
      'Puts a plate run in the protocol step it was run for. The run joins the step’s experiment, its plate run block goes straight after the step (or after the step’s last piece of data), and the step reads in progress. A block the notebook already had for the run is moved into the step. Finish the step with `set_step_done` once its last plate is in. Returns `{ block_id, step_block_id, record_id, plate_run_id, already_there }`. Sends `step_result` with `resultType` `plate_run`.',
    arguments: [
      {
        name: 'p_block_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_plate_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'publish_plate_run_measurements',
    rpc: 'publish_plate_run_measurements',
    label: 'Give a plate run’s results to its samples',
    description:
      'Writes what a quantified plate run read for each sample (its concentration, dilution already applied) to that sample as a measurement, so the result shows on the sample page. Only samples that read inside the standard curve get one. Running it again replaces the measurements this run wrote earlier; measurements from anywhere else are left alone. Returns `{ published, skipped }`. Sends `plate_run.measurements_published`.',
    arguments: [
      {
        name: 'p_plate_run_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'update_project_details',
    rpc: 'update_project_details',
    label: 'Edit a project',
    description:
      'Leave out what stays. `p_expected_revision` is the project’s `revision` as you read it, so two edits cannot overwrite each other. Needs to manage the project. Returns the project. Sends `project.updated`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_client_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_modality',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_stage',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_lead_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_default_reviewer_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_agreement_reference',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_started_on',
        type: 'date',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_project_description',
    rpc: 'set_project_description',
    label: 'Describe a project',
    description:
      'Plain text with light Markdown (headings, lists, bold, links). Send an empty `p_description` to clear it. Only the description changes, so it never clashes with an edit to the project’s other details. Needs to manage the project. Returns the project. Sends `project.updated`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'archive_project',
    rpc: 'archive_project',
    label: 'Archive a project',
    description:
      'Hides the project from everyday lists. Nothing is deleted and it can be restored. Needs to manage the project. Returns the project. Sends `project.archived`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'unarchive_project',
    rpc: 'unarchive_project',
    label: 'Restore a project',
    description:
      'Brings an archived project back. Needs to manage the project. Returns the project. Sends `project.restored`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_project_from_structure',
    rpc: 'create_project_from_structure',
    label: 'Start a project like another',
    description:
      'Makes a project with the source project’s plan (its tasks and deliverables, all set back to not started) and none of its records. Needs to manage the source. `p_expected_source_revision` is the source’s `revision`. Returns the new project. Sends `project.created`.',
    arguments: [
      {
        name: 'p_source_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_source_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_client_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_modality',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_stage',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_lead_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_default_reviewer_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_agreement_reference',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_started_on',
        type: 'date',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_plan_from_project',
    rpc: 'create_plan_from_project',
    label: 'Copy a project’s plan',
    description:
      'Copies the phases, milestones and their conditions from the source project into the target, moved so the first starts on `p_start_date`. Needs to be able to write in the workspace. Returns the counts of what was copied.',
    arguments: [
      {
        name: 'p_target_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_start_date',
        type: 'date',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'move_record_to_project',
    rpc: 'move_record_to_project',
    label: 'Move a record to another project',
    description:
      'Moves the record and everything in it. `p_expected_metadata_version` is the record’s `metadata_version`. Needs to edit both projects. Returns the record. Sends `record.moved`.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_project_folder',
    rpc: 'create_project_folder',
    label: 'Make a folder',
    description:
      'Optionally inside another folder. Needs to edit the project. Returns the folder. Sends `folder.created`.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parent_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'rename_project_folder',
    rpc: 'rename_project_folder',
    label: 'Rename a folder',
    description: 'Returns the folder. Sends `folder.updated`.',
    arguments: [
      {
        name: 'p_folder_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'delete_project_folder',
    rpc: 'delete_project_folder',
    label: 'Delete a folder',
    description:
      'A folder that still holds records cannot be deleted; move them first. Folders inside it move up one level. Needs to edit the project. Sends `folder.deleted`.',
    arguments: [
      {
        name: 'p_folder_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'move_records_to_folder',
    rpc: 'move_records_to_folder',
    label: 'Put records in a folder',
    description:
      'Moves records of one project into a folder of that project; leave the folder out to take them out of their folder. Returns how many moved. Sends `record.moved` for each.',
    arguments: [
      {
        name: 'p_project_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_record_ids',
        type: 'uuid[]',
        required: true,
        nullable: false,
      },
      {
        name: 'p_folder_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'move_to_folder',
    rpc: 'move_to_folder',
    label: 'Put datasets, sheets and pipelines in a folder',
    description:
      'A JSON array of `{ "kind": "dataset" | "sheet_instance" | "analysis_view" | "pipeline_definition", "id": "…" }`; leave the folder out to take them out of their folder. Returns how many moved. Sends `folder.item_placed` or `folder.item_removed` for each.',
    arguments: [
      {
        name: 'p_items',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_folder_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'follow_record',
    rpc: 'follow_record',
    label: 'Follow a record',
    description:
      'Its changes show in your Inbox under Following. Needs a personal token. Returns when you started following.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'unfollow_record',
    rpc: 'unfollow_record',
    label: 'Stop following a record',
    description: 'Needs a personal token.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'run_audit_verification',
    rpc: 'run_audit_verification',
    label: 'Check the audit log and signatures now',
    description:
      'Runs the full check the nightly job runs and adds its result to the audit log. Changes nothing else. Needs to manage audit settings. Returns the result. Sends `audit.verified`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'save_trail_evidence',
    rpc: 'save_trail_evidence',
    label: 'Keep a trail as evidence',
    description:
      'Saves the steps you picked from a record’s history, with a note, so they can be shown later. Saved evidence cannot be changed. Returns what was saved.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_steps',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_note',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'revoke_sql_login',
    rpc: 'revoke_sql_login',
    label: 'Revoke a SQL login',
    description:
      'The login stops working at once. Your own, or anyone’s for an owner or admin. Sends `sql_login.revoked`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_login_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'import_protocol',
    rpc: 'import_protocol',
    label: 'Import a protocol',
    description:
      'Creates a draft protocol with the steps, reagents and source line you give it, for a method written elsewhere such as a public protocol on protocols.io. Returns the protocol record and the number of steps. Sends `protocol.imported`, and `record.created` for the new protocol.',
    arguments: [
      {
        name: 'p_title',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_steps',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_reagents',
        type: 'text[]',
        required: false,
        nullable: false,
      },
      {
        name: 'p_source',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_reagent_movement',
    rpc: 'record_reagent_movement',
    label: 'Record material movement',
    description:
      'Receive, consume or adjust material stock through its governed movement operation.',
    arguments: [
      {
        name: 'p_reagent_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'integer',
        required: true,
        nullable: false,
      },
      {
        name: 'p_operation',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity_delta',
        type: 'numeric',
        required: false,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'record_board',
    rpc: 'record_board',
    label: 'List records by status',
    description:
      'Lists the records of one kind as a board: every status of the workflow the kind follows, in category order (`not_started`, `active`, `in_review`, `done`, `cancelled`), each with its `key`, `label`, `category`, how many records stand there (`count`) and the most recently updated ones (`records`: `id`, `identifier`, `title`, `status`, `projectId`, `metadataVersion`, `updatedAt`, `locked`). A record whose status the workflow no longer names gets a column of its own with `inWorkflow: false`. Archived and deleted records are left out. Reads only the records the caller may see. Changes nothing; move a record with `move_record`.',
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_project_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_limit',
        type: 'integer',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'record_results',
    rpc: 'record_results',
    label: 'Read every result on a record',
    description:
      'Returns `{ total, rows }`: each dataset row whose link column holds the record, newest first, with its measurement table (`tableId`, `tableKey`, `tableName`), its dataset, `source` (`live`, or `snapshot` with `snapshotId` and `snapshotLabel`) and every value as `{ key, label, type, unit, value, linksHere }`. A link column’s value is the linked record’s id. Only datasets you may see are included. Changes nothing.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_include_snapshots',
        type: 'boolean',
        required: false,
        nullable: false,
      },
      {
        name: 'p_limit',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_offset',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'record_workflow',
    rpc: 'record_workflow',
    label: 'Read a record workflow',
    description:
      "Returns the workflow a kind of record follows in the workspace: its statuses in order, each with its `key`, `label`, `category` (`not_started`, `active`, `in_review`, `done` or `cancelled`), whether new records start there (`isInitial`) and what alone may set it (`setBy`), and its rules (`needsReview`, `needsSignature`, `reasonWhenBackwards`, `requiredFields`, `movedBy`). `source` says whether it is the kind's own workflow, the workspace default or the built-in one; `canManage` whether the caller may change it. Samples, materials and files have no workflow. Changes nothing.",
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'move_record',
    rpc: 'move_record',
    label: 'Move a record to another status',
    description:
      "Moves a record to any status of the workflow its kind follows (read it with `record_workflow`) and keeps the rules: a status that only a review, an approval or a signature sets is refused, a workflow that needs review reaches a done status only through its approval, moving back to an earlier category needs a `p_reason`, the workflow's required fields must be filled before a record leaves not started, and a signed (locked) record stays locked. Built-in workflows keep today's moves: an experiment's fixed moves and a template's list. Returns the record. Sends `record.status_changed`.",
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_to_status',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'record_workflow_overview',
    rpc: 'record_workflow_overview',
    label: 'List record workflows',
    description:
      'Lists every kind of record that has a workflow with what it follows (`kind`, `built_in` or `workspace` or its own), its preset, its number of statuses and how many records it has, plus the workspace default workflow when there is one, whether the lab is regulated and what the caller may do (`level`: `view` or `manage`). Needs the Workflows setting (view or manage).',
    arguments: [],
  },
  {
    operation: 'record_workflow_preview',
    rpc: 'record_workflow_preview',
    label: 'Preview a record workflow change',
    description:
      'Returns how many records sit in each status a kind follows now (`counts`) and, with a preset (`simple`, `reviewed` or `regulated`), the workflow it would give (`workflow`), where each record would move (`moves`, `from` and `to` with their labels and the number of records) and whether the change needs a reason (`needsReason`). Changes nothing. Needs the Workflows setting (view or manage).',
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_preset',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'save_record_workflow',
    rpc: 'save_record_workflow',
    label: 'Save a record workflow',
    description:
      'Gives a kind of record its own workflow, or changes it, from the whole list of statuses and the rules: `{"statuses": [{"key"?, "label", "category", "isInitial"?, "setBy"?}], "needsReview"?, "needsSignature"?, "reasonWhenBackwards"?, "requiredFields"?, "movedBy"?}`. Keep a status\'s `key` to keep it (records store the key); a status without one is new. Rules left out keep their current value. Records in a status that is no longer listed move in the same call. Returns the workflow, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.',
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_workflow',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_version',
        type: 'integer',
        required: false,
        nullable: true,
      },
      {
        name: 'p_remap',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'apply_record_workflow_preset',
    rpc: 'apply_record_workflow_preset',
    label: 'Start a record workflow from a preset',
    description:
      'Replaces what a kind follows with a preset: `simple` (work starts and finishes, no review), `reviewed` (someone else approves) or `regulated` (review, then an electronic signature that locks the record). Records in a status the preset lacks move to the first status of the same category, or where `p_remap` says; preview it first with `record_workflow_preview`. Returns the workflow, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.',
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_preset',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_remap',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'remove_record_workflow',
    rpc: 'remove_record_workflow',
    label: 'Use the workspace default workflow',
    description:
      "Removes a kind's own workflow so it follows the workspace default (or the built-in workflow when there is none). Records in a status the default lacks move to the first status of the same category, or where `p_remap` says. Returns the workflow the kind follows now, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.",
    arguments: [
      {
        name: 'p_kind',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_remap',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'add_analysis_to_notebook',
    rpc: 'add_analysis_to_notebook',
    label: 'Add an analysis to a notebook',
    description:
      'Puts a saved analysis into an experiment’s notebook as a live block: the notebook shows its numbers and plot and keeps them current as the analysis or its data change, and the experiment’s Results tab lists it. Adding the same analysis to the same notebook again returns the block that is already there. Returns the block and `already_there`. Sends `analysis.added_to_notebook`.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_title',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_workspace_model',
    rpc: 'create_workspace_model',
    label: 'Add a record type',
    description:
      'Adds a record type (model) to the workspace, such as Cell line or Supplier, with the prefix its identifiers start with. It starts with a draft version to add fields to. Returns the type.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_identifier_prefix',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_model_subtype',
    rpc: 'create_model_subtype',
    label: 'Add a kind of a record type',
    description:
      'Adds a record type that is a kind of another, such as Antibody under Reagent. It has the parent’s fields and can add its own. Returns the new type.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parent_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_identifier_prefix',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'reparent_record_model',
    rpc: 'reparent_record_model',
    label: 'Move a record type under another',
    description:
      'Makes a record type a kind of another one, or a top-level type again when `p_parent_key` is null. Returns the type.',
    arguments: [
      {
        name: 'p_model_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_parent_key',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_registry_model',
    rpc: 'create_registry_model',
    label: 'Add a registry',
    description:
      'Adds a record type that works as a registry (cell lines, constructs): entries get a running number and likely duplicates are refused by the key fields. `p_fields` is a JSON list of `{ name, label, type, required, options }`. Returns the type.',
    arguments: [
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_prefix',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key_fields',
        type: 'text[]',
        required: true,
        nullable: false,
      },
      {
        name: 'p_sequence_field',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_request_model',
    rpc: 'create_request_model',
    label: 'Add a request form',
    description:
      'Adds a record type that people send as a request (a sequencing request, a stores order), with an intro shown on the form. `p_fields` is a JSON list of `{ name, label, type, required, options }`. Returns the type.',
    arguments: [
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_prefix',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_intro',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_starter_model',
    rpc: 'create_starter_model',
    label: 'Add a record type from a starter',
    description:
      'Adds a record type with its fields in one go, optionally used as an incident log. `p_fields` is a JSON list of `{ name, label, type, required, options }`. Returns the type.',
    arguments: [
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_prefix',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_incident_log',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_model_registry',
    rpc: 'set_model_registry',
    label: 'Make a record type a registry',
    description:
      'Turns a record type into a registry (or back), with the fields that say two entries are the same thing and the field that holds the running number. Returns the type.',
    arguments: [
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_is_registry',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key_fields',
        type: 'text[]',
        required: false,
        nullable: false,
      },
      {
        name: 'p_sequence_field',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_registry_lot_kind',
    rpc: 'set_registry_lot_kind',
    label: 'Choose a registry’s lot type',
    description:
      'Says which record type the lots of a registry entry are, such as Compound lot. Null takes it off. Returns the registry’s type.',
    arguments: [
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_lot_kind',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_registry_sameness_rule',
    rpc: 'set_registry_sameness_rule',
    label: 'Choose a registry’s same-thing rule',
    description:
      'Picks the plugin rule that decides when two entries of a registry are the same thing. `p_plugin_item` is `plugin.<plugin>.<rule>`; null goes back to the key fields.',
    arguments: [
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_plugin_item',
        type: 'text',
        required: true,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_model_incident_log',
    rpc: 'set_model_incident_log',
    label: 'Use a record type as an incident log',
    description:
      'Turns incident log behaviour on or off for a record type: entries show in the incident list with their severity and follow-up. Returns whether it is on.',
    arguments: [
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_enabled',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_request_form',
    rpc: 'set_request_form',
    label: 'Take requests on a record type',
    description:
      'Says whether people can send a record type as a request, the intro on the form, and who handles requests.',
    arguments: [
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_accepts',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_intro',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_handler_user_ids',
        type: 'text[]',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_model_field',
    rpc: 'create_model_field',
    label: 'Add a draft field',
    description:
      'Adds a field to a record type as a draft. It does nothing on records until it is switched on (`activate_model_field`). `p_logical_type` is `text`, `integer`, `decimal`, `boolean`, `date`, `timestamp`, `category` or `reference`. Returns the field.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_logical_type',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_nullable',
        type: 'boolean',
        required: false,
        nullable: false,
      },
      {
        name: 'p_default_value',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_validation',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_and_activate_model_field',
    rpc: 'create_and_activate_model_field',
    label: 'Add a field and switch it on',
    description:
      'Adds a field and switches it on in one go, with the choices of a category field. `p_options` is a JSON list of `{ key, label }`. Returns the field.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_logical_type',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_nullable',
        type: 'boolean',
        required: true,
        nullable: false,
      },
      {
        name: 'p_default_value',
        type: 'jsonb',
        required: true,
        nullable: true,
      },
      {
        name: 'p_validation',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_options',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_unit',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_description',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'activate_model_field',
    rpc: 'activate_model_field',
    label: 'Switch a field on',
    description:
      'Switches a draft field on, so records of the type show and keep it. Returns the field.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_model_field',
    rpc: 'update_model_field',
    label: 'Change a field',
    description:
      'Changes a field’s label, description, order, section, unit or checks. `p_patch` holds only what changes, such as `{ "label": "Passage", "show_in_list": true }`. A change that would break existing values goes through `apply_model_field_evolution`. Returns the field.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_patch',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retire_model_field',
    rpc: 'retire_model_field',
    label: 'Retire a field',
    description:
      'Takes a field out of use. Values already kept on records stay; new records no longer show it. Returns the field.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'configure_model_field_semantics',
    rpc: 'configure_model_field_semantics',
    label: 'Say what a draft field measures',
    description:
      'Sets what a draft field means: the quantity and unit it measures, one value or many, where a category’s choices come from, or which record type a reference points at. Returns the field.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_quantity',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_cardinality',
        type: 'text',
        required: false,
        nullable: false,
      },
      {
        name: 'p_category_source',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
      {
        name: 'p_relationship',
        type: 'jsonb',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'apply_model_field_evolution',
    rpc: 'apply_model_field_evolution',
    label: 'Change a field in use',
    description:
      'Makes a change `preview_model_field_evolution` checked. A change that needs confirming is refused with `SB071` unless `p_confirm` is true; one that would lose data is refused with `SB072`.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_action',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_patch',
        type: 'jsonb',
        required: false,
        nullable: false,
      },
      {
        name: 'p_confirm',
        type: 'boolean',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_model_field_option',
    rpc: 'create_model_field_option',
    label: 'Add a choice to a category field',
    description:
      'Adds a choice to a category field, such as `frozen` / Frozen to a Status field. Returns the option.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_display_order',
        type: 'integer',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_model_field_option',
    rpc: 'update_model_field_option',
    label: 'Rename or move a choice',
    description:
      'Changes the label people see for a choice, or where it sits. What is stored does not change. Returns the option.',
    arguments: [
      {
        name: 'p_option_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_label',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_display_order',
        type: 'integer',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retire_model_field_option',
    rpc: 'retire_model_field_option',
    label: 'Retire a choice',
    description:
      'Stops a choice being offered. Records that already have it keep it. Returns the option.',
    arguments: [
      {
        name: 'p_option_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_model_rule',
    rpc: 'create_model_rule',
    label: 'Add a rule to a record type',
    description:
      'Adds a check on records of a type, such as “Passage must be under 30”. `p_effect` is `warn` (shown, not enforced), `block` (refuses the save) or `flag_block_submit` (can be saved, cannot be submitted). Returns the rule.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_keys',
        type: 'text[]',
        required: true,
        nullable: false,
      },
      {
        name: 'p_condition',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_effect',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_message',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_model_rule',
    rpc: 'update_model_rule',
    label: 'Change a rule',
    description:
      'Changes a rule’s name, fields, condition, effect or message. `p_patch` holds only what changes. Returns the rule.',
    arguments: [
      {
        name: 'p_rule_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_patch',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'remove_model_rule',
    rpc: 'remove_model_rule',
    label: 'Remove a rule',
    description: 'Takes a rule off a record type.',
    arguments: [
      {
        name: 'p_rule_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'configure_model_relationship_rule',
    rpc: 'configure_model_relationship_rule',
    label: 'Set how record types link',
    description:
      'Says how many links of a kind a record must or may have to records of another type, such as “every Lot links to exactly one Compound” (`p_min_links` 1, `p_max_links` 1). Setting it again for the same pair changes it. Returns the rule.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_source_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_link_type',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_min_links',
        type: 'integer',
        required: false,
        nullable: false,
      },
      {
        name: 'p_max_links',
        type: 'integer',
        required: false,
        nullable: true,
      },
      {
        name: 'p_label',
        type: 'text',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'remove_model_relationship_rule',
    rpc: 'remove_model_relationship_rule',
    label: 'Remove a link rule',
    description: 'Takes off a rule for how records of two types link.',
    arguments: [
      {
        name: 'p_rule_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_record_model_version',
    rpc: 'create_record_model_version',
    label: 'Start a new version of a record type',
    description:
      'Starts a draft of the next version of a record type from the current one. Records stay on their version until it is published and they are moved onto it. Returns the version.',
    arguments: [
      {
        name: 'p_model_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'replace_record_model_version_definition',
    rpc: 'replace_record_model_version_definition',
    label: 'Change a draft version of a record type',
    description:
      'Replaces what a draft version holds (its fields, sections and layout) with `p_definition`. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_definition',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'discard_record_model_version',
    rpc: 'discard_record_model_version',
    label: 'Throw away a draft version of a record type',
    description:
      'Deletes a draft version that was never published. A published version cannot be thrown away.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'publish_record_model_version',
    rpc: 'publish_record_model_version',
    label: 'Publish a version of a record type',
    description:
      'Makes a draft version the current one. New records use it; existing ones stay on their version until moved. Needs `schema:publish`. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'migrate_open_experiments_to_model_version',
    rpc: 'migrate_open_experiments_to_model_version',
    label: 'Move open experiments onto a version',
    description:
      'Moves every experiment of the type that is not finished (draft, planned, in progress, on hold or in review) onto a published version. Signed records stay where they are. Needs `schema:publish`. Returns how many moved.',
    arguments: [
      {
        name: 'p_model_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'upgrade_record_model_record',
    rpc: 'upgrade_record_model_record',
    label: 'Move a record onto a newer version',
    description:
      'Moves one record onto a published version of its type. Returns the record.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_metadata_version',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_model_type',
    rpc: 'set_model_type',
    label: 'Change what type a record is',
    description:
      'Moves a record, project or instrument to another type of the same family, such as Reagent to Antibody, with the new type’s field values. `p_host` is `records`, `project` or `instrument`. A signed record keeps its type.',
    arguments: [
      {
        name: 'p_host',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_custom_fields',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_experiment_fields',
    rpc: 'set_experiment_fields',
    label: 'Set an experiment’s reviewer and end date',
    description:
      'Sets who reviews an experiment and when it is planned to end. Returns the record.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reviewer_user_id',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_planned_end',
        type: 'date',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_sheet_definition',
    rpc: 'create_sheet_definition',
    label: 'Add a sheet layout',
    description:
      'Adds a reusable sheet layout (columns, parameters, calculations) with its first draft version. Returns `{ definition, version }`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_sheet_definition',
    rpc: 'update_sheet_definition',
    label: 'Rename a sheet layout',
    description:
      'Changes a sheet layout’s name or description. `p_patch` holds only what changes. Returns the definition.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_patch',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_sheet_definition_version',
    rpc: 'create_sheet_definition_version',
    label: 'Start a new version of a sheet layout',
    description:
      'Starts a draft of the next version of a sheet layout. Returns the version.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_definition_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_sheet_definition_draft',
    rpc: 'update_sheet_definition_draft',
    label: 'Change a draft sheet layout',
    description:
      'Replaces the layout of a draft version. A published version cannot change. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'publish_sheet_definition_version',
    rpc: 'publish_sheet_definition_version',
    label: 'Publish a sheet layout',
    description:
      'Makes a draft version available for new sheets and templates. Needs `schema:publish`. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retire_sheet_definition_version',
    rpc: 'retire_sheet_definition_version',
    label: 'Retire a version of a sheet layout',
    description:
      'Stops a published version being offered for new sheets. Sheets made from it keep working. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retire_sheet_definition',
    rpc: 'retire_sheet_definition',
    label: 'Retire a sheet layout',
    description:
      'Stops a sheet layout being offered. Sheets made from it keep working, and it can be restored. Returns the definition.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'restore_sheet_definition',
    rpc: 'restore_sheet_definition',
    label: 'Restore a sheet layout',
    description: 'Offers a retired sheet layout again. Returns the definition.',
    arguments: [
      {
        name: 'p_definition_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'extract_sheet_definition_draft',
    rpc: 'extract_sheet_definition_draft',
    label: 'Turn a sheet into a definition',
    description:
      'Makes a new sheet layout, as a draft, from the chosen columns of a sheet. Returns `{ definition, version }`.',
    arguments: [
      {
        name: 'p_instance_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_instance_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_selection',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'promote_local_field',
    rpc: 'promote_local_field',
    label: 'Make a sheet column a shared field',
    description:
      'Makes a column that only one sheet has into a field of a record type or a dataset schema, and points the sheet at it. Send the same `p_idempotency_key` to retry safely. Returns what changed.',
    arguments: [
      {
        name: 'p_instance_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_field_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_schema_definition_id',
        type: 'uuid',
        required: true,
        nullable: true,
      },
      {
        name: 'p_idempotency_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_model_key',
        type: 'text',
        required: false,
        nullable: true,
      },
      {
        name: 'p_schema_version_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'rename_sheet_instance',
    rpc: 'rename_sheet_instance',
    label: 'Rename a sheet',
    description: 'Gives a sheet a new name. Returns the sheet.',
    arguments: [
      {
        name: 'p_instance_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'insert_sheet_block',
    rpc: 'insert_sheet_block',
    label: 'Add a measurement table to a notebook',
    description:
      'Adds a table block for a dataset schema to a notebook, after a block or at the end. Returns the block.',
    arguments: [
      {
        name: 'p_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_after_block_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_expected_structure_version',
        type: 'integer',
        required: false,
        nullable: true,
      },
      {
        name: 'p_dataset_schema_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'create_notebook_template',
    rpc: 'create_notebook_template',
    label: 'Add a notebook template',
    description:
      'Adds a notebook template with its first draft version. Returns `{ template, version }`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_key',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_description',
        type: 'text',
        required: true,
        nullable: true,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'create_notebook_template_version',
    rpc: 'create_notebook_template_version',
    label: 'Start a new version of a template',
    description:
      'Starts a draft of the next version of a notebook template. Returns the version.',
    arguments: [
      {
        name: 'p_template_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_template_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'update_notebook_template_version',
    rpc: 'update_notebook_template_version',
    label: 'Change a draft template',
    description:
      'Replaces what a draft version holds. A published version cannot change. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_configuration',
        type: 'jsonb',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'retarget_notebook_template_sheet_placement',
    rpc: 'retarget_notebook_template_sheet_placement',
    label: 'Point a template’s sheet at another version',
    description:
      'Changes which sheet layout version a sheet in a draft template is made from. Returns the template version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_placement_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_target_definition_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'publish_notebook_template_version',
    rpc: 'publish_notebook_template_version',
    label: 'Publish a template',
    description:
      'Makes a draft version the one new notebooks are made from. Needs `schema:publish`. Returns the version.',
    arguments: [
      {
        name: 'p_version_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_expected_revision',
        type: 'bigint',
        required: true,
        nullable: false,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'convert_quantity',
    rpc: 'convert_quantity',
    label: 'Convert a value to another unit',
    description:
      'Returns `{ value, unit, from: { value, unit }, dimension }`: the value in `p_to_unit`, rounded to 12 significant figures, as the database stores a value typed in another unit. Converts only between units of the same kind (mass, volume, concentration, time, temperature, pressure …) from the built-in unit table (`lab_units`); a "×10⁶" in front of a unit scales it. Refuses units of different kinds. Changes nothing.',
    arguments: [
      {
        name: 'p_value',
        type: 'numeric',
        required: true,
        nullable: false,
      },
      {
        name: 'p_from_unit',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_to_unit',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'complete_workspace_setup',
    rpc: 'complete_workspace_setup',
    label: 'Finish setting up the workspace',
    description:
      'The first set-up: the lab’s name (1 to 120 characters), its IANA time zone and which starter tables to add (`plate_reader`, `qpcr`, `chromatography`, `cell_counts`, `general`). Marks the workspace set up. Needs workspace admin. Returns `{ installed }`. Sends `workspace.setup.completed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_name',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_timezone',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'p_starter_keys',
        type: 'text[]',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'install_starter_structures',
    rpc: 'install_starter_structures',
    label: 'Add starter tables',
    description:
      'Adds the starter measurement tables the workspace does not have yet (`plate_reader`, `qpcr`, `chromatography`, `cell_counts`, `general`); leave the list out for all of them. They are ordinary tables people can change. Needs to edit tables. Returns the keys added.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_keys',
        type: 'text[]',
        required: false,
        nullable: true,
      },
    ],
  },
  {
    operation: 'set_join_domains',
    rpc: 'set_join_domains',
    label: 'Set who can join by email domain',
    description:
      'Replaces the list of email domains whose people can join the workspace themselves, and the role they join as (`scientist`, `analyst`, `reviewer` or `viewer`). An empty list turns it off. You can only add your own verified email domain; public mail domains and domains another workspace has are refused. Needs to manage members. Returns `{ domains, role }`. Sends `workspace.join_domains.changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_domains',
        type: 'text[]',
        required: true,
        nullable: false,
      },
      {
        name: 'p_role',
        type: 'text',
        required: false,
        nullable: false,
      },
    ],
  },
  {
    operation: 'set_regulated_lab',
    rpc: 'set_regulated_lab',
    label: 'Turn regulated-lab rules on or off',
    description:
      'Turns on or off the rules regulated labs need (such as approving parsers before regulated data uses them). Needs to manage General settings. Returns the settings. Sends `workspace.regulated_lab.changed`.',
    arguments: [
      {
        name: 'p_workspace_id',
        type: 'uuid',
        required: true,
        nullable: false,
        server: 'workspace',
      },
      {
        name: 'p_regulated',
        type: 'boolean',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'resolve_cell_conflict',
    rpc: 'resolve_cell_conflict',
    label: 'Settle a cell conflict',
    description:
      'Settles a cell that changed in two places while one was offline: the value to keep (either side’s, or another) and why. The decision goes into the sheet’s history under your name. Needs to edit the sheet. Returns the conflict.',
    arguments: [
      {
        name: 'p_conflict_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_value',
        type: 'jsonb',
        required: true,
        nullable: true,
      },
      {
        name: 'p_reason',
        type: 'text',
        required: true,
        nullable: false,
      },
    ],
  },
  {
    operation: 'assign_planner_item_to_study',
    rpc: 'assign_planner_item_to_study',
    label: 'File planner work under a study',
    description:
      'Puts a workstream (with its tasks that have no study) or a single task under a study. Give exactly one of the workstream and the task. Needs to edit both.',
    arguments: [
      {
        name: 'p_study_record_id',
        type: 'uuid',
        required: true,
        nullable: false,
      },
      {
        name: 'p_workstream_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
      {
        name: 'p_task_id',
        type: 'uuid',
        required: false,
        nullable: true,
      },
    ],
  },
]
