from datetime import datetime, timedelta, timezone

from sheetbase_plugin import store


def on_release(input):
    """React to a released sample.

    It reads its own store (host_call), then answers with what it wants done:
    `acts` asks Sheetbase to add a planner task as the person who released the
    sample, under the workspace's agent permissions (it may run now, wait in
    that person's Inbox, or be refused), and `store` keeps the new count.
    Each act has a key, so a retry never adds the task twice.
    """
    # Keep the ids of the samples released so far, not a bare counter: the same
    # event run twice gives the same list, so a retry changes nothing.
    sample = input["event"]["entityId"]
    released = store.get("releases", default=[]) or []
    if sample not in released:
        released = released + [sample]
    count = len(released)

    # Build on the time of the release, not the clock: a retry must ask for
    # exactly the same task, so Sheetbase can see it has already done it.
    starts = datetime.fromisoformat(input["event"]["occurredAt"].replace("Z", "+00:00"))
    ends = starts + timedelta(hours=1)

    return {
        "acts": [
            store.act(
                "log-release",
                "create_study_task",
                p_title=f"Log release number {count} in the freezer log",
                p_starts_at=starts.astimezone(timezone.utc).isoformat(),
                p_ends_at=ends.astimezone(timezone.utc).isoformat(),
            )
        ],
        "store": [store.keep("releases", released)],
    }
