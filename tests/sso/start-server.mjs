// Starts the production server with company sign-in pointed at the Keycloak
// that CI (or a developer) runs on KEYCLOAK_URL, loading with the realm in
// tests/sso/realm.json. The SAML metadata is read from Keycloak, so it has to
// be up first.
import { spawn } from 'node:child_process'

const keycloak = process.env.KEYCLOAK_URL ?? 'http://localhost:8180'
const realm = `${keycloak}/realms/lab`

async function waitFor(url) {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const reply = await fetch(url)

      if (reply.ok) return await reply.text()
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error(`Keycloak did not answer at ${url}`)
}

await waitFor(`${realm}/.well-known/openid-configuration`)
const metadata = await waitFor(`${realm}/protocol/saml/descriptor`)

const child = spawn('node', ['scripts/start-prod.mjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    OIDC_ISSUER_URL: realm,
    OIDC_CLIENT_ID: 'sheetbase',
    OIDC_CLIENT_SECRET: 'sheetbase-sso-secret',
    OIDC_PROVIDER_NAME: 'Keycloak',
    SAML_IDP_METADATA: metadata,
    SAML_EMAIL_DOMAINS: 'lab.test',
    SAML_PROVIDER_NAME: 'Keycloak SAML',
    SAML_GROUPS_ATTRIBUTE: 'groups',
  },
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('exit', (code) => process.exit(code ?? 0))
