"""Studies over the namespace: the study, its workstreams, tasks, deliverables and plan."""
from __future__ import annotations

from _helpers import first


def test_a_study_gets_a_plan(client, workspace_id, project_id, unique):
    study = first(
        client.studies.create_study(
            workspace_id=workspace_id,
            title=f"Live study {unique}",
            home_project_id=project_id,
            summary="Made by the SDK",
        )
    )
    assert study["kind"] == "study"

    stream = first(
        client.studies.create_study_workstream(
            workspace_id=workspace_id, name=f"Cell work {unique}", project_id=project_id
        )
    )
    task = first(
        client.studies.create_study_task(
            workspace_id=workspace_id,
            title=f"Seed plates {unique}",
            workstream_id=stream["id"],
            project_id=project_id,
            priority="high",
            starts_at="2026-12-14T09:00:00Z",
            ends_at="2026-12-15T17:00:00Z",
        )
    )
    assert task["workstream_id"] == stream["id"]

    edited = first(client.studies.edit_study_task(task_id=task["id"], status="in_progress", progress_percent=40))
    assert edited["status"] == "in_progress"
    assert edited["progress_percent"] == 40

    deliverable = first(
        client.studies.create_study_deliverable(task_id=task["id"], name=f"Plates seeded {unique}")
    )
    assert client.tables.study_deliverables.get(deliverable["id"]) is not None

    other = first(client.rpc.create_project(title=f"Second project {unique}"))
    client.studies.link_study_project(study_record_id=study["id"], project_id=other["id"])
    linked = client.tables.study_projects.list(where={"study_record_id": study["id"]})
    assert {row["project_id"] for row in linked} == {project_id, other["id"]}

    snapshot = first(client.studies.snapshot_study_plan(study_record_id=study["id"], reason="Baseline"))
    assert snapshot

    client.studies.delete_study_task(task_id=task["id"])
    assert client.tables.study_tasks.get(task["id"]) is None


def test_a_milestone_template_is_applied_to_a_project(client, workspace_id, project_id, unique):
    template = first(
        client.studies.create_milestone_template(
            workspace_id=workspace_id,
            name=f"Live template {unique}",
            milestones=[{"title": "Kick-off", "offsetDays": 0}, {"title": "Report", "offsetDays": 14}],
        )
    )
    assert template["name"] == f"Live template {unique}"
    client.studies.apply_milestone_template(
        project_id=project_id, template_id=template["id"], start_date="2026-12-14"
    )
    client.studies.delete_milestone_template(template_id=template["id"])
