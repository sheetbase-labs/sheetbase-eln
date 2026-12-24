# Plugin trust API

A plugin can carry a signature (`plugin.sig`), so an administrator sees who made
it and that no file changed since. Which signers a lab trusts comes from two
places: the keys that ship with the install (`plugins/trusted-keys.json` and
`SHEETBASE_PLUGIN_TRUSTED_KEYS`) and the keys an administrator adds in Settings
→ Plugins → Signers. Unsigned plugins work as always and are marked as such.

Adding or removing a key changes who the lab trusts to sign code. It is a
person's act in the app, needs the right to manage plugins, and is recorded in
the audit trail as `extension.trusted_key.added` or
`extension.trusted_key.removed` (the key itself is not in the event). It is not
offered to API tokens, agents, the assistant or pipelines. Removing a key never
switches a plugin off: the plugins it signed stay on and show as signed by a key
the lab no longer trusts.

Reading is open to anyone who can see plugins.

| Operation                  | Scope      | Does                                        |
| -------------------------- | ---------- | ------------------------------------------- |
| `list_plugin_trusted_keys` | `lab:read` | The keys an administrator added to this lab |

`list_plugin_trusted_keys` returns `[{ keyId, name, publicKey, addedAt, addedBy }]`.
It leaves out the keys that ship with the install.

## `GET /api/plugins/trust`

A session, or a personal token with `lab:read`. Changes nothing. Answers:

```json
{
  "signers": [{ "keyId": "…", "name": "Acme Labs", "source": "lab", "addedAt": "…" }],
  "installed": [
    {
      "key": "cell-count",
      "name": "Cell count",
      "version": "1.1.0",
      "trust": { "state": "verified", "signer": "Acme Labs", "keyId": "…" }
    }
  ],
  "catalogue": [ … ]
}
```

- `signers`: every key this lab trusts. `source` is `app` (ships with the
  install) or `lab` (an administrator added it).
- `installed[].trust.state`: `unsigned`; `verified` (the files are as the signer
  signed them); `key-not-trusted` (signed with a key the lab doesn't trust, for
  instance one that was removed; the plugin is still on); `changed` (the
  files differ from what was signed); `invalid` (the signature file can't be
  read).
- `catalogue`: as `GET /api/plugins/catalogue`.

The same answer is the MCP tool `sheetbase.plugin.trust` (read scope
`lab:read`, optional `section`: `signers`, `installed` or `catalogue`) and the
assistant tool `sheetbase.plugin_trust.read`. The Python and TypeScript SDKs
have `plugins.trust()` and `plugins.catalogue()`.

## Events

| Event                           | When                                    |
| ------------------------------- | --------------------------------------- |
| `extension.trusted_key.added`   | An administrator made a key trusted     |
| `extension.trusted_key.removed` | An administrator stopped trusting a key |

Payload: `keyId` and `name`.
