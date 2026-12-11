// Just enough of Keycloak's admin API to change a person's groups mid-test.
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8180'

async function adminToken(): Promise<string> {
  const reply = await fetch(
    `${KEYCLOAK}/realms/master/protocol/openid-connect/token`,
    {
      method: 'POST',
      body: new URLSearchParams({
        client_id: 'admin-cli',
        username: 'admin',
        password: 'admin',
        grant_type: 'password',
      }),
    },
  )

  const body = (await reply.json()) as { access_token: string }

  return body.access_token
}

async function admin(path: string, init: RequestInit = {}) {
  const reply = await fetch(`${KEYCLOAK}/admin/realms/lab${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await adminToken()}`,
      'Content-Type': 'application/json',
    },
  })

  if (!reply.ok) throw new Error(`Keycloak ${path} answered ${reply.status}`)

  return reply
}

async function idOf(path: string): Promise<string> {
  const found = (await (await admin(path)).json()) as { id: string }[]

  return found[0].id
}

export async function putInGroup(email: string, group: string): Promise<void> {
  const user = await idOf(
    `/users?username=${encodeURIComponent(email)}&exact=true`,
  )
  const groupId = await idOf(`/groups?search=${group}&exact=true`)

  await admin(`/users/${user}/groups/${groupId}`, { method: 'PUT' })
}

export async function takeOutOfGroup(
  email: string,
  group: string,
): Promise<void> {
  const user = await idOf(
    `/users?username=${encodeURIComponent(email)}&exact=true`,
  )
  const groupId = await idOf(`/groups?search=${group}&exact=true`)

  await admin(`/users/${user}/groups/${groupId}`, { method: 'DELETE' })
}
