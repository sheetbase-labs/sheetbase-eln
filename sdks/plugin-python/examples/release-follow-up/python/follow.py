from sheetbase_plugin import store


def on_release(input):
    """React to a released sample.

    It reads its own store (host_call), then answers with what it wants done:
    `acts` asks Sheetbase to add a planner task as the person who released the
    sample, under the workspace's agent permissions (it may run now, wait in
    that person's Inbox, or be refused), and `store` keeps the new count.
    Each act has a key, so a retry never adds the task twice.
    """
    count = (store.get("releases", default=0) or 0) + 1

    return {
        "acts": [
            store.act(
                "log-release",
                "create_study_task",
                p_title=f"Log release number {count} in the freezer log",
            )
        ],
        "store": [store.keep("releases", count)],
    }
