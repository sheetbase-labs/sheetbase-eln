import { blockDescriptor, isBlockType } from './registry'
import { PAYLOAD_SCHEMA_VERSION } from './schema-version'
import type { BlockValidationError } from './validators'

export {
  EMPTY_RICH_TEXT_PAYLOAD,
  isEmptyRichText,
  isRichTextPayload,
  richTextToPlainText,
} from './rich-text-data'

export { RichTextContent } from './rich-text'

export type {
  RichTextDocument,
  RichTextMark,
  RichTextPayload,
} from './rich-text-data'

export {
  CHART_PALETTE,
  CHART_SPEC_VERSION,
  CHART_TYPES,
  validateChartPayload,
  validateChartSpec,
} from '../chart-spec'

export type {
  ChartBlockPayload,
  ChartSpec,
  ChartType,
  FrozenChart,
} from '../chart-spec'

export {
  ASSIGNMENT_ROLES,
  PLATE_FORMATS,
  PLATE_MAP_SPEC_VERSION,
  ROLE_STYLES,
  FORMAT_DIMENSIONS,
  defaultPlateMapSpec,
  parseWellCode,
  rowLabel as plateRowLabel,
  validatePlateMapPayload,
  validatePlateMapSpec,
  wellCode,
} from '../plate-map'

export type {
  AssignmentRole,
  PlateFormat,
  PlateMapBlockPayload,
  PlateMapSpec,
  PlateValidationConfig,
  SampleRef as PlateSampleRef,
  Volume as PlateVolume,
  WellAssignment as PlateWellAssignment,
} from '../plate-map'

export {
  CORRECTIVE_ACTION_STATUSES,
  CORRECTIVE_ACTION_STATUS_LABEL,
  EMPTY_CORRECTIVE_ACTIONS_PAYLOAD,
  EMPTY_SIGNATURE_REQUEST_PAYLOAD,
  SIGNATURE_REQUEST_MEANINGS,
  SIGNATURE_REQUEST_STATE_LABEL,
  correctiveActionOwner,
  correctiveActionsSummary,
  isCorrectiveActionsPayload,
  isSignatureRequestPayload,
  requiredSectionChecklist,
  requestedSignatureRows,
  signatureRequestExplanation,
  signatureRequestState,
  validateCorrectiveActions,
  validateSignatureRequest,
} from '../notebook-action-blocks'

export type {
  ActionBlockContext,
  CorrectiveActionItem,
  CorrectiveActionStatus,
  CorrectiveActionsPayload,
  CorrectiveActionsSummary,
  RequestedSignatureRow,
  RequiredSectionEntry,
  SignatureRequestPayload,
  SignatureRequestState,
} from '../notebook-action-blocks'

export type { BlockType } from './registry'

export { PAYLOAD_SCHEMA_VERSION }

export type { BlockValidationError } from './validators'

export interface BlockValidationResult {
  ok: boolean

  type: string

  payloadSchemaVersion: number
  errors: Array<{ code: BlockValidationError; field?: string; message: string }>
}

export interface BlockInput {
  type: string
  payload: unknown
  payloadSchemaVersion?: number
}

function fail(
  type: string,
  payloadSchemaVersion: number,
  errors: Array<{
    code: BlockValidationError
    field?: string
    message: string
  }>,
): BlockValidationResult {
  return { ok: false, type, payloadSchemaVersion, errors }
}

function ok(type: string, payloadSchemaVersion: number): BlockValidationResult {
  return { ok: true, type, payloadSchemaVersion, errors: [] }
}

export function validateBlock(input: BlockInput): BlockValidationResult {
  const payloadSchemaVersion =
    input.payloadSchemaVersion ?? PAYLOAD_SCHEMA_VERSION

  if (!isBlockType(input.type)) {
    return fail(input.type, payloadSchemaVersion, [
      {
        code: 'unknown_block_type',
        field: 'type',
        message: `unsupported block type: ${input.type}`,
      },
    ])
  }

  if (payloadSchemaVersion !== PAYLOAD_SCHEMA_VERSION) {
    return fail(input.type, payloadSchemaVersion, [
      {
        code: 'unsupported_payload_schema_version',
        field: 'payloadSchemaVersion',
        message: `unsupported payload schema version: ${payloadSchemaVersion} (expected ${PAYLOAD_SCHEMA_VERSION})`,
      },
    ])
  }

  const errors = blockDescriptor(input.type)!.validate(input.payload)

  if (errors.length > 0) {
    return fail(input.type, payloadSchemaVersion, errors)
  }

  return ok(input.type, payloadSchemaVersion)
}

export function isBlockPayloadValid(input: BlockInput): boolean {
  return validateBlock(input).ok
}
