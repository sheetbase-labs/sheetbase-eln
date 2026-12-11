"""Analyses over the namespace: save and delete a view."""
from __future__ import annotations

from _helpers import first


def test_an_analysis_view_is_saved_and_deleted(client, unique):
    saved = first(
        client.analyses.save_analysis_view(name=f"View {unique}", id=None, charts=[{"kind": "bar", "title": "Signal by group"}], source_revisions=[])
    )
    assert saved["name"] == f"View {unique}"
    renamed = first(
        client.analyses.save_analysis_view(
            id=saved["id"], name=f"View B {unique}", charts=[{"kind": "bar", "title": "Signal by group"}], source_revisions=[]
        )
    )
    assert renamed["id"] == saved["id"]
    assert client.tables.analysis_views.get(saved["id"])["name"] == f"View B {unique}"
    client.analyses.delete_analysis_view(id=saved["id"])
    assert client.tables.analysis_views.get(saved["id"]) is None
