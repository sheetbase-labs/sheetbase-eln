"""Instruments over the namespace: set one up, book it, service it and take it out of service."""
from __future__ import annotations

from _helpers import first


def test_an_instrument_is_set_up_and_serviced(client, workspace_id, user_id, unique):
    made = first(
        client.instruments.create_instrument(
            workspace_id=workspace_id,
            name=f"Plate reader {unique}",
            instrument_type="spectrophotometer",
            vendor="BMG",
            serial_number=f"SN-{unique}",
        )
    )
    assert made["name"] == f"Plate reader {unique}"

    client.instruments.update_instrument(instrument_id=made["id"], location="Bench 4")
    assert client.tables.instruments.get(made["id"])["location"] == "Bench 4"

    client.instruments.set_instrument_booking_rules(instrument_id=made["id"], max_booking_minutes=120)
    client.instruments.record_instrument_calibration(
        instrument_id=made["id"], performed_at="2026-12-01", due_at="2027-06-01", notes="Annual"
    )
    assert client.tables.instrument_calibrations.list(where={"instrument_id": made["id"]})

    client.instruments.log_instrument_service(
        instrument_id=made["id"], kind="repair", visited_on="2026-12-02", summary="Replaced the lamp"
    )
    history = client.instruments.instrument_history(instrument_id=made["id"])
    assert history

    client.instruments.set_instrument_out_of_service(
        instrument_id=made["id"], out_of_service=True, reason="Lamp failed", expected_back_on="2026-12-20"
    )
    stored = client.tables.instruments.get(made["id"])
    assert stored["out_of_service_at"] is not None or stored.get("status") == "out_of_service"
    client.instruments.set_instrument_out_of_service(instrument_id=made["id"], out_of_service=False, work_done="New lamp")


def test_an_instrument_is_booked_and_the_booking_cancelled(client, workspace_id, user_id, unique):
    made = first(client.instruments.create_instrument(workspace_id=workspace_id, name=f"Cycler {unique}"))
    client.instruments.set_instrument_qualification(
        instrument_id=made["id"], user_id=user_id, valid_until="2027-12-31"
    )
    resources = client.tables.calendar_resources.list()
    mine = [row for row in resources if made["id"] in (row.get("instrument_id"), row.get("id"))]
    assert mine, "an instrument has a calendar resource to book"
    booking = first(
        client.instruments.create_booking(
            workspace_id=workspace_id,
            resource_id=mine[0]["id"],
            title=f"Run {unique}",
            starts_at="2026-12-15T09:00:00Z",
            ends_at="2026-12-15T11:00:00Z",
        )
    )
    assert booking["title"] == f"Run {unique}"
    edited = first(client.instruments.edit_booking(booking_id=booking["id"], title=f"Run B {unique}"))
    assert edited["title"] == f"Run B {unique}"
    client.instruments.cancel_booking(booking_id=booking["id"])
    assert client.tables.calendar_bookings.get(booking["id"])["status"] == "cancelled"
