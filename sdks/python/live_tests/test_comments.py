"""Comments over the namespace: write on a sample, reply, resolve, edit and delete."""
from __future__ import annotations

from _helpers import first


def test_a_thread_on_a_sample(client, project_id, unique):
    sample = first(client.samples.register_samples(project_id=project_id, samples=[{"title": f"Talked about {unique}"}]))
    comment = first(
        client.comments.create_record_comment(
            record_id=sample["id"], target_kind="record", target={}, body=f"Is this the right buffer? {unique}"
        )
    )
    reply = first(client.comments.reply_to_comment(parent_id=comment["id"], body="Yes, checked."))
    assert reply["parentId"] == comment["id"]
    assert reply["rootId"] == comment["id"]

    thread = client.comments.record_comments(record_id=sample["id"])
    assert {row["id"] for row in thread} >= {comment["id"], reply["id"]}

    client.comments.edit_comment(comment_id=reply["id"], body="Yes, checked twice.")
    assert client.tables.comments.get(reply["id"])["body"] == "Yes, checked twice."

    client.comments.resolve_comment_thread(comment_id=comment["id"])
    assert client.tables.comments.get(comment["id"])["state"] == "resolved"

    client.comments.delete_comment(comment_id=reply["id"])
    assert client.tables.comments.get(reply["id"])["deleted_at"] is not None
