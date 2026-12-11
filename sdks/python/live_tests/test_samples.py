"""Samples over the namespace: register, find, change quantity, move, quarantine, archive."""
from __future__ import annotations

import pytest
from _helpers import first

from sheetbase.errors import StaleVersionError


def test_a_sample_goes_through_its_life(client, project_id, unique):
    barcode = f"BC-{unique}"
    made = client.samples.register_samples(
        project_id=project_id,
        samples=[{"title": f"Live sample {unique}", "barcode": barcode, "quantity": 10}],
    )
    sample = first(made)
    assert sample["kind"] == "sample"
    assert sample["properties"]["barcode"] == barcode

    found = client.samples.lookup_sample_by_barcode(barcode=barcode)
    assert [row["id"] for row in found] == [sample["id"]]

    received = first(
        client.samples.receive_sample(
            record_id=sample["id"],
            quantity=5,
            location="Freezer A, shelf 1",
            expected_metadata_version=sample["metadata_version"],
        )
    )
    assert received["properties"]["storageLocation"] == "Freezer A, shelf 1"
    assert received["properties"]["quantity"] == 15

    used = first(
        client.samples.consume_sample(
            record_id=sample["id"], quantity=3, expected_metadata_version=received["metadata_version"]
        )
    )
    assert used["properties"]["quantity"] == 12
    assert used["metadata_version"] == received["metadata_version"] + 1

    edited = first(
        client.samples.edit_sample(
            record_id=sample["id"],
            expected_metadata_version=used["metadata_version"],
            title=f"Renamed {unique}",
            properties=used["properties"],
            tags=["live"],
            notes="edited by the SDK",
            custom_fields={},
        )
    )
    assert edited["title"] == f"Renamed {unique}"
    assert edited["tags"] == ["live"]

    moved = first(
        client.samples.transfer_sample(
            record_id=sample["id"],
            to_location="Freezer A, shelf 2",
            expected_metadata_version=edited["metadata_version"],
        )
    )
    assert moved["properties"]["storageLocation"] == "Freezer A, shelf 2"

    held = first(
        client.samples.quarantine_sample(
            record_id=sample["id"],
            expected_metadata_version=moved["metadata_version"],
            reason="Looks cloudy",
        )
    )
    assert held["status"] == "quarantined"

    archived = first(
        client.samples.archive_sample(
            record_id=sample["id"], expected_metadata_version=held["metadata_version"]
        )
    )
    assert archived["archived_at"] is not None
    restored = first(
        client.samples.restore_sample(
            record_id=sample["id"], expected_metadata_version=archived["metadata_version"]
        )
    )
    assert restored["archived_at"] is None
    assert client.records.get(sample["id"]).title == f"Renamed {unique}"


def test_a_stale_version_is_refused(client, project_id, unique):
    sample = first(
        client.samples.register_samples(
            project_id=project_id, samples=[{"title": f"Stale {unique}", "quantity": 1}]
        )
    )
    with pytest.raises(StaleVersionError):
        client.samples.consume_sample(
            record_id=sample["id"], quantity=1, expected_metadata_version=sample["metadata_version"] + 5
        )
