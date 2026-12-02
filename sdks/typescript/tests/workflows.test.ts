import { describe, it, expect } from "vitest";
import { SheetbaseClient } from "../src/client.js";
import { BASE_URL, CREDENTIAL, createMockFetch, recordRow, type MockRoute } from "./helpers.js";

function makeClient(routes: MockRoute[]) {
  const fetch = createMockFetch(routes);
  const client = new SheetbaseClient({
    baseUrl: BASE_URL,
    credential: CREDENTIAL,
    scopes: ["lab:read", "schema:write", "projects:write"],
    fetch,
  });
  return { client, fetch };
}

const rpc = (name: string, json: unknown): MockRoute => ({
  method: "POST",
  path: `/api/db/rpc/${name}`,
  handler: () => ({ status: 200, json }),
});

function bodyOf(fetch: ReturnType<typeof createMockFetch>, name: string) {
  const call = fetch.calls.filter((c) => c.url.endsWith(`/api/db/rpc/${name}`)).at(-1);
  return JSON.parse(call!.body!);
}

describe("WorkflowsResource", () => {
  it("get, overview", async () => {
    const { client, fetch } = makeClient([
      rpc("record_workflow", { kind: "report", statuses: [] }),
      rpc("record_workflow_overview", { kinds: [] }),
    ]);
    expect((await client.workflows.get("report")).kind).toBe("report");
    expect(bodyOf(fetch, "record_workflow")).toEqual({ p_kind: "report" });
    expect(await client.workflows.overview()).toEqual({ kinds: [] });
    expect(bodyOf(fetch, "record_workflow_overview")).toEqual({});
    client.close();
  });

  it("preview leaves the preset out unless given", async () => {
    const { client, fetch } = makeClient([rpc("record_workflow_preview", { counts: [] })]);
    await client.workflows.preview("experiment");
    expect(bodyOf(fetch, "record_workflow_preview")).toEqual({ p_kind: "experiment" });
    await client.workflows.preview("experiment", "regulated");
    expect(bodyOf(fetch, "record_workflow_preview")).toEqual({
      p_kind: "experiment",
      p_preset: "regulated",
    });
    client.close();
  });

  it("save sends the whole workflow", async () => {
    const { client, fetch } = makeClient([rpc("save_record_workflow", { version: 1 })]);
    const workflow = { statuses: [{ label: "Writing up", category: "active" as const }] };
    await client.workflows.save("report", workflow, {
      expectedVersion: 0,
      remap: { archived: "published" },
      reason: "tidy",
    });
    expect(bodyOf(fetch, "save_record_workflow")).toEqual({
      p_kind: "report",
      p_workflow: workflow,
      p_expected_version: 0,
      p_remap: { archived: "published" },
      p_reason: "tidy",
    });
    client.close();
  });

  it("applyPreset and remove", async () => {
    const { client, fetch } = makeClient([
      rpc("apply_record_workflow_preset", {}),
      rpc("remove_record_workflow", {}),
    ]);
    await client.workflows.applyPreset("protocol", "simple", { reason: "why not" });
    await client.workflows.remove("protocol", { remap: { a: "b" } });
    expect(bodyOf(fetch, "apply_record_workflow_preset")).toEqual({
      p_kind: "protocol",
      p_preset: "simple",
      p_remap: null,
      p_reason: "why not",
    });
    expect(bodyOf(fetch, "remove_record_workflow")).toEqual({
      p_kind: "protocol",
      p_remap: { a: "b" },
      p_reason: null,
    });
    client.close();
  });
});

describe("records.move and records.board", () => {
  it("move returns the record", async () => {
    const { client, fetch } = makeClient([rpc("move_record", recordRow)]);
    const record = await client.records.move(recordRow.id, "in_progress", 7, {
      reason: "Reagent arrived",
    });
    expect(record.kind).toBe("experiment");
    expect(bodyOf(fetch, "move_record")).toEqual({
      p_record_id: recordRow.id,
      p_to_status: "in_progress",
      p_expected_metadata_version: 7,
      p_reason: "Reagent arrived",
    });
    client.close();
  });

  it("board", async () => {
    const { client, fetch } = makeClient([rpc("record_board", { columns: [] })]);
    await client.records.board("experiment", { limit: 10 });
    expect(bodyOf(fetch, "record_board")).toEqual({
      p_kind: "experiment",
      p_project_id: null,
      p_limit: 10,
    });
    await client.records.board("experiment", { projectId: "p1" });
    expect(bodyOf(fetch, "record_board")).toEqual({ p_kind: "experiment", p_project_id: "p1" });
    client.close();
  });
});
