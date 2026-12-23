-- A live link for plugin developers.
--
-- `sheetbase-plugin dev --to <address>` installs a plugin into a test
-- workspace on every save. It may only work when an administrator has switched
-- the link on for that workspace (it expires by itself) and the developer
-- brings a personal token with the new `plugins:dev` scope. A plugin that an
-- administrator reviewed and installed the normal way is never replaced by a
-- live copy; only a plugin that arrived through the link (`dev_linked`) is.
ALTER TABLE internal.api_credentials
    DROP CONSTRAINT chk_api_credentials_scopes;
--> statement-breakpoint
ALTER TABLE internal.api_credentials
    ADD CONSTRAINT chk_api_credentials_scopes CHECK (
        cardinality(scopes) > 0
        AND scopes <@ ARRAY[
            'projects:read','projects:write','datasets:read','datasets:write',
            'schema:read','schema:write','schema:publish','sheets:read','sheets:write',
            'models:read','models:write','templates:read','templates:write',
            'reviews:read','reviews:write','files:read','files:write',
            'webhooks:read','webhooks:write','agent_operations:read',
            'agent_operations:write','pipelines:read','pipelines:write',
            'lab:read','lab:write','admin:read','admin:write','people:read','people:write',
            'facility:read','facility:write','plugins:dev'
        ]::text[]
    );
--> statement-breakpoint
CREATE TABLE internal.plugin_dev_links (
    workspace_id uuid PRIMARY KEY REFERENCES api.workspaces(id) ON DELETE CASCADE,
    enabled_by_user_id text,
    enabled_at timestamp with time zone NOT NULL DEFAULT now(),
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT chk_plugin_dev_links_window CHECK (expires_at > enabled_at AND expires_at <= enabled_at + interval '31 days')
);
--> statement-breakpoint
ALTER TABLE internal.plugin_dev_links OWNER TO migrator;
--> statement-breakpoint
ALTER TABLE internal.extension_packages
    ADD COLUMN dev_linked boolean NOT NULL DEFAULT false;
