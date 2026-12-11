"""Plates over the namespace: a design, a run and a layout template."""
from __future__ import annotations

from _helpers import first


def test_a_plate_design_and_run(client, workspace_id, project_id, unique):
    design = first(
        client.plates.create_plate_design(
            workspace_id=workspace_id, name=f"Design {unique}", project_id=project_id, format="96_well", rows=8, cols=12
        )
    )
    assert design["name"] == f"Design {unique}"

    run = first(
        client.plates.create_plate_run(name=f"Run {unique}", format="96_well", project_id=project_id, design_id=design["id"])
    )
    assert client.tables.plate_runs.get(run["id"])["name"] == f"Run {unique}"

    client.plates.archive_plate_run(plate_run_id=run["id"])
    assert client.tables.plate_runs.get(run["id"])["status"] == "archived"


def test_a_layout_template_is_saved_and_changed(client, workspace_id, unique):
    made = first(
        client.plates.save_plate_layout_template(
            workspace_id=workspace_id, name=f"Layout {unique}", format="96_well", rows=8, cols=12, layout={"controls": []}
        )
    )
    changed = first(
        client.plates.save_plate_layout_template(
            workspace_id=workspace_id,
            name=f"Layout B {unique}",
            template_id=made["id"],
            format="96_well",
            rows=8,
            cols=12,
            layout={"controls": []},
        )
    )
    assert changed["id"] == made["id"]
    assert changed["name"] == f"Layout B {unique}"
