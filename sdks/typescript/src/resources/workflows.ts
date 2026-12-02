/**
 * Record workflows: read, preview, change and remove the status workflow a kind follows.
 *
 * Every method returns the server's JSON as is. Read the `category` of a
 * status, never its key, to know what it means: a lab names its own statuses.
 * Reading needs `lab:read`; changing a workflow needs `schema:write` and the
 * Workflows setting.
 */
import type { HttpTransport } from "../http.js";

export type WorkflowPreset = "simple" | "reviewed" | "regulated";
export type WorkflowCategory =
  | "not_started"
  | "active"
  | "in_review"
  | "done"
  | "cancelled";

export interface WorkflowStatusInput {
  /** Leave out for a new status; one is made from the label. */
  key?: string;
  label: string;
  category: WorkflowCategory;
  isInitial?: boolean;
  setBy?: "review" | "return" | "approval" | "signature" | null;
}

export interface WorkflowInput {
  statuses: WorkflowStatusInput[];
  needsReview?: boolean;
  needsSignature?: boolean;
  reasonWhenBackwards?: boolean;
  requiredFields?: Array<"assignee" | "reviewer" | "project" | "planned_end">;
  movedBy?: "editors" | "owner_assignee";
}

export interface WorkflowChangeOptions {
  /** Where records go when their status is removed: `{ old_key: "new_key" }`. */
  remap?: Record<string, string>;
  /** Why. Required when a change takes protection away in a regulated lab. */
  reason?: string;
}

export class WorkflowsResource {
  constructor(private readonly transport: HttpTransport) {}

  /** The workflow a kind follows (its own, the workspace default or the built-in one). */
  async get(kind: string): Promise<any> {
    return this.transport.post("/api/db/rpc/record_workflow", {
      jsonBody: { p_kind: kind },
    });
  }

  /** Every kind with a workflow, what it follows and how many records it holds. */
  async overview(): Promise<any> {
    return this.transport.post("/api/db/rpc/record_workflow_overview", {
      jsonBody: {},
    });
  }

  /**
   * Count records per status, and where a preset would move them. Changes
   * nothing. `kind` null is the workspace default.
   */
  async preview(kind: string | null = null, preset?: WorkflowPreset): Promise<any> {
    const jsonBody: Record<string, unknown> = { p_kind: kind };
    if (preset !== undefined) jsonBody.p_preset = preset;
    return this.transport.post("/api/db/rpc/record_workflow_preview", { jsonBody });
  }

  /**
   * Give a kind its own workflow, or change it, from the whole list of
   * statuses. `kind` null saves the workspace default. `expectedVersion` is the
   * version you started from (0 when the kind follows the default); a stale one
   * is refused.
   */
  async save(
    kind: string | null,
    workflow: WorkflowInput,
    options?: WorkflowChangeOptions & { expectedVersion?: number },
  ): Promise<any> {
    return this.transport.post("/api/db/rpc/save_record_workflow", {
      jsonBody: {
        p_kind: kind,
        p_workflow: workflow,
        p_expected_version: options?.expectedVersion ?? null,
        p_remap: options?.remap ?? null,
        p_reason: options?.reason ?? null,
      },
    });
  }

  /** Replace what a kind follows with `simple`, `reviewed` or `regulated`. */
  async applyPreset(
    kind: string,
    preset: WorkflowPreset,
    options?: WorkflowChangeOptions,
  ): Promise<any> {
    return this.transport.post("/api/db/rpc/apply_record_workflow_preset", {
      jsonBody: {
        p_kind: kind,
        p_preset: preset,
        p_remap: options?.remap ?? null,
        p_reason: options?.reason ?? null,
      },
    });
  }

  /** Drop a kind's own workflow so it follows the workspace default. */
  async remove(kind: string, options?: WorkflowChangeOptions): Promise<any> {
    return this.transport.post("/api/db/rpc/remove_record_workflow", {
      jsonBody: {
        p_kind: kind,
        p_remap: options?.remap ?? null,
        p_reason: options?.reason ?? null,
      },
    });
  }
}
