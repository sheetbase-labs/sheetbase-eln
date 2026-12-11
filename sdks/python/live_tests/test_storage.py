"""Storage over the namespace: build a freezer, find it again and count it."""
from __future__ import annotations

from _helpers import first


def test_a_freezer_is_built_and_counted(client, workspace_id, unique):
    code = unique[:4].upper()
    site = first(client.storage.create_storage_location(workspace_id=workspace_id, level="site", name=f"Site {unique}", code=f"S{code}"))
    room = first(
        client.storage.create_storage_location(
            workspace_id=workspace_id, level="room", name=f"Room {unique}", code=f"R{code}", parent_location_id=site["id"]
        )
    )
    unit = first(
        client.storage.create_storage_location(
            workspace_id=workspace_id,
            level="unit",
            name=f"Freezer {unique}",
            code=f"F{code}",
            parent_location_id=room["id"],
            temperature_min_c=-86,
            temperature_max_c=-70,
        )
    )
    assert unit["name"] == f"Freezer {unique}"

    client.storage.update_storage_location(level="unit", location_id=unit["id"], name=f"Freezer B {unique}")
    assert client.tables.storage_units.get(unit["id"])["name"] == f"Freezer B {unique}"

    shelf = first(
        client.storage.create_storage_location(
            workspace_id=workspace_id, level="shelf", name="Shelf 1", parent_location_id=unit["id"]
        )
    )
    rack = first(
        client.storage.create_storage_location(
            workspace_id=workspace_id, level="rack", name="Rack 1", parent_location_id=shelf["id"]
        )
    )
    box = first(
        client.storage.create_storage_box(
            workspace_id=workspace_id, rack_id=rack["id"], name=f"Box {unique}", code=f"B{code}", rows=9, cols=9
        )
    )
    positions = client.tables.storage_positions.list(where={"box_id": box["id"]})
    assert len(positions) == 81

    counting = first(client.storage.start_stocktake(scope_level="unit", scope_id=unit["id"]))
    assert counting["status"] == "open"
    client.storage.cancel_stocktake(stocktake_id=counting["id"])
    assert client.tables.stocktakes.get(counting["id"])["status"] == "cancelled"

    client.storage.set_storage_location_archived(level="shelf", location_id=shelf["id"], archived=True)
    assert client.tables.storage_shelves.get(shelf["id"])["archived_at"] is not None
