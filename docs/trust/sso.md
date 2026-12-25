---
title: Single sign-on and directory sync
description: OIDC, SAML 2.0 and SCIM 2.0 in Sheetbase, with a setup checklist and the evidence behind each claim.
---

# Single sign-on and directory sync

Short answer: yes to all three. People can sign in through your identity
provider with **OpenID Connect or SAML 2.0**, and the provider can add, change
and switch off accounts through **SCIM 2.0**. Setup steps, every environment
variable and the exact addresses are in
[Authentication](../operations/authentication.md); this page is the summary a
security reviewer reads first.

## What works

| Need                         | Answer                                                                                                                                                                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OIDC                         | Any provider (Entra ID, Okta, Google Workspace, Keycloak). Authorisation-code flow with PKCE; issuer checked on the response; a verified email is required.                                                                         |
| SAML 2.0                     | Entra ID, Okta, ADFS, Shibboleth, Google Workspace and others. SP-initiated, HTTP-Redirect binding. Sheetbase publishes service-provider metadata.                                                                                  |
| What a SAML response must be | Signed against the configured certificate, for our audience, inside its validity window (two minutes of skew), in answer to a request we made, and never seen before. Unsolicited responses and single logout are off.              |
| Domain control               | `SAML_EMAIL_DOMAINS` is required. An address outside the listed domains is refused, so a provider cannot sign in as someone from a domain it does not own.                                                                          |
| Roles from groups            | Identity-provider groups map to Sheetbase roles (Settings > Members and roles > Ways to join > Sign-in groups). Highest mapped role wins; no groups at all leaves the role alone, so a misconfigured provider cannot demote anyone. |
| SCIM 2.0                     | Users and groups, `PATCH` (Okta and Entra dialects), `userName`/`displayName` filters, paging. Bulk, sort and ETags are not supported. Tokens are hashed, shown once, revocable, rate-limited to 600 calls a minute.                |
| Leavers                      | `active: false` or delete suspends the person at once. Their work stays and the change records how much was open so it can be handed over.                                                                                          |
| MFA                          | For OIDC and SAML it is the identity provider's policy. Sheetbase adds TOTP and passkeys for its own email-link sign-in. Signing a record always asks for a separate signing credential, even after SSO.                            |
| Sessions                     | Database-backed, revocable, signed HTTP-only cookies. Idle timeout 30 minutes in a regulated lab, 12 hours otherwise.                                                                                                               |

## Limits to know about

- **One SAML provider per installation.** Providers are set in the environment,
  not added from the app. A lab with two identity providers cannot use SAML for
  both.
- **No provider-started sign-in** (IdP-initiated) and **no single logout from
  the provider's side**. People start from Sheetbase; signing out of the
  identity provider does not end a Sheetbase session, which times out on its
  own. Signing out of Sheetbase does end an OpenID Connect session at the
  provider too (SAML sign-out ends only the Sheetbase session).
- **No SSO tile or app-gallery listing** with Entra, Okta or Google. The
  manual setup is a few minutes of copy and paste, but it is manual.
- **Not tested against a live Entra ID or Okta tenant by us.** The SAML tests
  sign in through the running app with messages signed by a test provider, and
  refuse a response signed by someone else, replayed, unsolicited or expired.
  SCIM is tested over HTTP against the app. Every pull request also runs real
  browser sign-ins, OpenID Connect and SAML, against a Keycloak server (first
  sign-in, joining by domain, roles from groups, sign-out and back in, a
  switched-off person, an address outside the domain, a suspended member). That
  proves the protocol and account rules against a real provider, not each
  vendor's own quirks: how Entra or Okta name the groups claim, or their
  metadata. A pilot lab's tenant is the honest test.

## Setup checklist for a lab's IT team

1. Pick OIDC or SAML. OIDC is simpler when the provider offers both.
2. Register Sheetbase with the provider using the redirect or ACS address from
   [Authentication](../operations/authentication.md). Release a **verified email**.
3. Set the environment variables for the method, restart, and check the
   sign-in button appears with the label you chose.
4. Sign in as a test account. Confirm the account lands with the expected role.
5. (Optional) List your groups under Settings > Members and roles > Sign-in
   groups and give each a role.
6. (Optional) Create a SCIM token, point the provider's provisioning at
   `<BETTER_AUTH_URL>/api/scim/v2`, and push one test user and one test group.
7. Switch the test user off in the provider and confirm Sheetbase suspends them.

## Evidence

- `tests/sso/company-sign-in.test.ts`: the real-provider browser journey
  (`playwright.sso.config.ts`, realm in `tests/sso/realm.json`).
- `tests/db/auth-saml.test.ts` and `src/lib/saml-config.ts`: SAML configuration
  and the account rules (domain takeover, role from groups).
- `tests/db/scim.test.ts`, `src/lib/scim.test.ts`, `src/lib/scim.server.test.ts`:
  users, groups, patch dialects, suspension and token handling.
- Requirement `VAL-ID-01` in the [validation evidence](validation-evidence.md):
  session idle timeout, with an install check.
