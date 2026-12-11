"""Reviews over the namespace: read the workflow options, then approve, ask for changes and reject."""
from __future__ import annotations

import pytest

from sheetbase.errors import SheetbaseError


def _state(client, submission_id):
    row = client.tables.review_submissions.get(submission_id)
    assert row is not None
    return row["state"]


def test_the_review_workflows_can_be_read(client):
    options = client.reviews.review_workflow_options()
    assert options
    assert client.reviews.available_review_workflows() is not None


def test_a_submission_is_approved(client, submissions):
    target = submissions[0]
    assert _state(client, target["id"]) == "submitted"
    client.reviews.approve_review(
        submission_id=target["id"], expected_revision_digest=target["digest"], note="Looks right"
    )
    assert _state(client, target["id"]) == "approved"


def test_changes_are_requested_and_a_stale_digest_is_refused(client, submissions):
    target = submissions[1]
    with pytest.raises(SheetbaseError):
        client.reviews.request_changes_on_review(
            submission_id=target["id"], expected_revision_digest="not-the-digest", note="x"
        )
    assert _state(client, target["id"]) == "submitted"
    client.reviews.request_changes_on_review(
        submission_id=target["id"], expected_revision_digest=target["digest"], note="Add the controls"
    )
    assert _state(client, target["id"]) == "returned"


def test_a_submission_is_rejected(client, submissions):
    target = submissions[2]
    client.reviews.reject_review(
        submission_id=target["id"], expected_revision_digest=target["digest"], note="Wrong protocol"
    )
    assert _state(client, target["id"]) == "rejected"
