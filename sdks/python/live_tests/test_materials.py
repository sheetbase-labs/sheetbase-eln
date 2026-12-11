"""Materials and stock over the namespace: add a material, receive lots, reorder, move stock."""
from __future__ import annotations

import pytest
from _helpers import first

from sheetbase.errors import SheetbaseError


def _material(client, project_id, unique, **extra):
    return client.records.create(
        project_id=project_id,
        kind="material",
        title=f"Live buffer {unique}",
        status="available",
        properties={"lot": f"LOT-{unique}", "quantity": 100, "unit": "mL", "expiry": "2027-06-30", **extra},
    )


def test_a_reorder_goes_from_request_to_received_stock(client, project_id, unique):
    material = _material(client, project_id, unique)

    order = first(
        client.materials.request_reagent_order(material_record_id=str(material.id), quantity=500, unit="mL")
    )
    assert order["status"] == "requested"

    with pytest.raises(SheetbaseError):
        client.materials.request_reagent_order(material_record_id=str(material.id), quantity=1)

    ordered = first(
        client.materials.mark_reagent_ordered(
            order_id=order["id"], order_reference=f"PO-{unique}", supplier="Reagent Co", expected_on="2026-12-20"
        )
    )
    assert ordered["status"] == "ordered"

    received = first(
        client.materials.receive_reagent_order(order_id=order["id"], lot=f"LOT-NEW-{unique}", expiry="2027-12-31")
    )
    assert received["status"] == "received"
    assert client.tables.reagent_orders.get(order["id"])["status"] == "received"


def test_an_open_reorder_can_be_cancelled(client, project_id, unique):
    material = _material(client, project_id, unique)
    order = first(client.materials.request_reagent_order(material_record_id=str(material.id), quantity=5))
    client.materials.cancel_reagent_order(order_id=order["id"], reason="Not needed")
    assert client.tables.reagent_orders.get(order["id"])["status"] == "cancelled"


def test_a_replacement_lot_and_a_stock_movement(client, project_id, unique):
    material = _material(client, project_id, unique)

    replacement = first(
        client.materials.register_replacement_lot(
            reagent_record_id=str(material.id),
            lot=f"LOT-2-{unique}",
            expiry="2028-01-31",
            quantity=250,
            unit="mL",
            reason="First lot ran out",
        )
    )
    assert replacement["lot"] == f"LOT-2-{unique}"
    assert replacement["identifier"].startswith("MAT-")
    assert replacement["id"] != str(material.id)

    moved = first(
        client.materials.record_reagent_movement(
            reagent_record_id=str(replacement["id"]),
            expected_metadata_version=replacement["metadataVersion"],
            operation="consume",
            quantity_delta=10,
            reason="Buffer exchange",
        )
    )
    assert moved
    movements = client.tables.reagent_movements.list(where={"reagent_record_id": replacement["id"]})
    assert movements


def test_safety_information_and_attention(client, project_id, unique):
    material = _material(client, project_id, unique)
    client.materials.set_material_safety(
        record_id=str(material.id),
        pictograms=["GHS07"],
        signal_word="Warning",
        hazard_statements=["H315"],
    )
    stored = client.tables.material_safety.list(where={"record_id": str(material.id)})
    assert stored and stored[0]["signal_word"] == "warning"
    assert client.materials.reagent_attention_summary(expiry_warning_days=365) is not None
