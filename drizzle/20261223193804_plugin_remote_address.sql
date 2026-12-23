-- A plugin whose logic runs at an address outside Sheetbase.
--
-- The address comes from the plugin's package (`remote.url` in plugin.json) and
-- is approved by the administrator who installs it. Sheetbase signs every call
-- with `remote_secret` (sealed, shown to the administrator once so they can set
-- it in their own service). A private network address stays refused until an
-- administrator switches `remote_allow_private` on for that plugin; an update
-- that moves the plugin to another address switches it off again.
ALTER TABLE internal.extension_packages
    ADD COLUMN remote_url text,
    ADD COLUMN remote_secret text,
    ADD COLUMN remote_allow_private boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE internal.extension_packages
    ADD CONSTRAINT chk_extension_packages_remote CHECK (
        (remote_url IS NULL AND remote_secret IS NULL AND NOT remote_allow_private)
        OR (remote_url IS NOT NULL AND char_length(remote_url) BETWEEN 8 AND 500)
    );
