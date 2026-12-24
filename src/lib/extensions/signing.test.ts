// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { PLUGIN_SIGNATURE_FILE, checkPluginSignature, keyIdOf } from './signing'
import type { TrustedSigner } from './signing'
import { trustedSigners } from './trusted-signers.server'

const script = join(process.cwd(), 'scripts/plugin-signing.mjs')

function signedFolder() {
  const root = mkdtempSync(join(tmpdir(), 'plugin-sign-'))
  const folder = join(root, 'acme')

  mkdirSync(join(folder, 'python'), { recursive: true })
  writeFileSync(join(folder, 'plugin.json'), '{"id":"acme.one"}')
  writeFileSync(join(folder, 'python/main.py'), 'print("é")\n')

  const out = execFileSync('node', [script, 'keygen', join(root, 'acme-key')], {
    encoding: 'utf8',
  })

  const key = z
    .object({ publicKey: z.string() })
    .parse(JSON.parse(out.slice(0, out.indexOf('\n}') + 2)))

  execFileSync('node', [
    script,
    'sign',
    folder,
    join(root, 'acme-key.private.pem'),
  ])

  const files = {
    'plugin.json': readFileSync(join(folder, 'plugin.json'), 'utf8'),
    'python/main.py': readFileSync(join(folder, 'python/main.py'), 'utf8'),
    [PLUGIN_SIGNATURE_FILE]: readFileSync(
      join(folder, PLUGIN_SIGNATURE_FILE),
      'utf8',
    ),
  }

  const signer: TrustedSigner = {
    name: 'Acme Labs',
    publicKey: key.publicKey,
    keyId: keyIdOf(key.publicKey),
  }

  return { files, signer, root }
}

describe('plugin signatures', () => {
  it('shows who signed a plugin the script signed', async () => {
    const { files, signer } = signedFolder()

    expect(await checkPluginSignature(files, [signer])).toEqual({
      state: 'verified',
      signer: 'Acme Labs',
      keyId: signer.keyId,
    })
  })

  it('leaves an unsigned plugin as unsigned', async () => {
    const { files, signer } = signedFolder()
    const { [PLUGIN_SIGNATURE_FILE]: _gone, ...rest } = files

    expect(await checkPluginSignature(rest, [signer])).toEqual({
      state: 'unsigned',
    })
  })

  it('refuses a plugin whose files changed after signing', async () => {
    const { files, signer } = signedFolder()

    const result = await checkPluginSignature(
      { ...files, 'python/main.py': 'print("evil")\n' },
      [signer],
    )

    expect(result).toMatchObject({ state: 'refused', reason: 'changed' })
  })

  it('refuses a file added after signing', async () => {
    const { files, signer } = signedFolder()

    const result = await checkPluginSignature({ ...files, 'python/x.py': '' }, [
      signer,
    ])

    expect(result).toMatchObject({ state: 'refused', reason: 'changed' })
  })

  it('refuses a key the install does not trust', async () => {
    const { files } = signedFolder()
    const other = signedFolder().signer

    const result = await checkPluginSignature(files, [other])

    expect(result).toMatchObject({ state: 'refused', reason: 'unknown-key' })
  })

  it('refuses a signature made by a different key under the trusted key id', async () => {
    const { files, signer } = signedFolder()
    const forged = signedFolder()

    const result = await checkPluginSignature(
      {
        ...files,
        [PLUGIN_SIGNATURE_FILE]: forged.files[PLUGIN_SIGNATURE_FILE].replace(
          forged.signer.keyId,
          signer.keyId,
        ),
      },
      [signer],
    )

    expect(result).toMatchObject({ state: 'refused', reason: 'bad-signature' })
  })

  it('refuses an unreadable signature file', async () => {
    const { files, signer } = signedFolder()

    expect(
      await checkPluginSignature(
        { ...files, [PLUGIN_SIGNATURE_FILE]: 'nope' },
        [signer],
      ),
    ).toMatchObject({ state: 'refused', reason: 'unreadable' })
  })
})

describe('signing a packed plugin', () => {
  it('adds a signature a trusted key verifies, and tampering breaks it', async () => {
    const { signer, root } = signedFolder()
    const archive = join(root, 'acme.sbplugin')

    writeFileSync(
      archive,
      zipSync({
        'plugin.json': strToU8('{"id":"acme.one"}'),
        'python/main.py': strToU8('print("é")\n'),
      }),
    )

    execFileSync('node', [
      script,
      'sign',
      archive,
      join(root, 'acme-key.private.pem'),
    ])

    const files = Object.fromEntries(
      Object.entries(unzipSync(readFileSync(archive))).map(([name, bytes]) => [
        name,
        strFromU8(bytes),
      ]),
    )

    expect(await checkPluginSignature(files, [signer])).toMatchObject({
      state: 'verified',
      signer: 'Acme Labs',
    })

    expect(
      await checkPluginSignature({ ...files, 'python/main.py': 'x' }, [signer]),
    ).toMatchObject({ state: 'refused', reason: 'changed' })
  })
})

describe('trusted signers', () => {
  it('reads the shipped list and the environment list, and ignores bad text', () => {
    const { signer, root } = signedFolder()

    writeFileSync(
      join(root, 'trusted-keys.json'),
      JSON.stringify([{ name: 'Acme Labs', publicKey: signer.publicKey }]),
    )

    expect(trustedSigners(root, undefined)).toEqual([signer])
    expect(trustedSigners(root, 'not json')).toEqual([signer])
    expect(trustedSigners(join(root, 'none'), undefined)).toEqual([])
  })
})
