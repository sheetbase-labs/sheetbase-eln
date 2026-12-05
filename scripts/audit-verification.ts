import { Client } from 'pg'

import { verifyWorkspaces } from '../src/lib/audit-verification'

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL

if (!connectionString) {
  console.error(
    'audit:verify needs MIGRATION_DATABASE_URL (or DATABASE_URL) to be set',
  )
  process.exit(2)
}

const client = new Client({ connectionString })

async function main() {
  await client.connect()
  const checked = await verifyWorkspaces(client, 0)

  let failures = 0

  for (const { slug, result } of checked) {
    const summary = [
      `workspace=${slug}`,
      `ok=${result.ok}`,
      `chainEntries=${result.chain.entriesChecked}`,
      `signedRevisions=${result.signedRevisions.checked}`,
    ]

    if (!result.ok) {
      failures += 1
      summary.push(
        `firstBadSequence=${result.chain.firstBadSequence ?? '-'}`,
        `firstBadRevision=${result.signedRevisions.firstBadRevisionId ?? '-'}`,
      )
    }

    console.log(summary.join(' '))
  }

  if (failures > 0) {
    console.error(
      `audit:verify FAILED for ${failures} workspace(s); see the System entries in the audit log`,
    )
    process.exitCode = 1
  }
}

main()
  .catch((cause: unknown) => {
    console.error('audit:verify failed:', cause)
    process.exitCode = 1
  })
  .finally(() => client.end())
