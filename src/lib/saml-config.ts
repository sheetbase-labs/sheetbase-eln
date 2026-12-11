import type { SSOOptions } from '@better-auth/sso'
import { z } from 'zod'

import { SAML_PROVIDER_ID } from './auth-methods'
import type { SamlConfig } from './auth-methods'

const REDIRECT_BINDING = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect'
const EMAIL_FORMAT = 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress'

export function samlServiceProvider(baseUrl: string, config: SamlConfig) {
  const root = baseUrl.replace(/\/+$/, '')

  return {
    entityId:
      config.spEntityId ??
      `${root}/api/auth/sso/saml2/sp/metadata?providerId=${SAML_PROVIDER_ID}`,
    acsUrl: `${root}/api/auth/sso/saml2/sp/acs/${SAML_PROVIDER_ID}`,
    metadataUrl: `${root}/api/auth/sso/saml2/sp/metadata?providerId=${SAML_PROVIDER_ID}`,
  }
}

/**
 * Sheetbase does not sign its sign-in requests. Some providers (Keycloak's
 * realm metadata, for one) advertise `WantAuthnRequestsSigned="true"` whether
 * or not the client checks signatures, and the SAML library then refuses to
 * start a sign-in at all. Say "false" so the sign-in starts; a provider that
 * truly insists on signed requests rejects it with its own, clearer message.
 */
export function relaxSignedRequestFlag(metadata: string): string {
  return metadata.replace(
    /(WantAuthnRequestsSigned\s*=\s*)(["'])true\2/gi,
    '$1$2false$2',
  )
}

export type SamlAttributeValue = string | readonly unknown[] | null | undefined

const samlAttribute = z.union([z.array(z.unknown()), z.string()])

const singleName = z.string()

export function groupsFromAttribute(
  value: SamlAttributeValue,
): string[] | null {
  if (value === undefined || value === null) return null

  const attribute = samlAttribute.safeParse(value)

  if (!attribute.success) return []

  const entries = Array.isArray(attribute.data)
    ? attribute.data
    : attribute.data.split(',')

  return entries.flatMap((entry) => {
    const name = singleName.safeParse(entry)

    return name.success && name.data.trim() ? [name.data.trim()] : []
  })
}

export function samlPluginOptions(
  config: SamlConfig,
  deps: {
    baseUrl: string
    applyGroups: (userId: string, groups: string[]) => Promise<void>
  },
): SSOOptions {
  const sp = samlServiceProvider(deps.baseUrl, config)

  const mapping = {
    id: 'nameID',
    email: config.emailAttribute ?? 'email',
    name: config.nameAttribute ?? 'displayName',
  }

  const groupsMapping = config.groupsAttribute
    ? { ...mapping, extraFields: { groups: config.groupsAttribute } }
    : mapping

  const idpMetadata = config.idpMetadata
    ? { metadata: relaxSignedRequestFlag(config.idpMetadata) }
    : {
        entityID: config.idpEntityId ?? '',
        cert: config.idpCert,
        singleSignOnService: [
          { Binding: REDIRECT_BINDING, Location: config.idpSsoUrl ?? '' },
        ],
      }

  return {
    defaultSSO: [
      {
        providerId: SAML_PROVIDER_ID,

        domain: config.emailDomains.join(','),
        samlConfig: {
          issuer: sp.entityId,
          entryPoint: config.idpSsoUrl ?? '',
          cert: config.idpCert,
          audience: sp.entityId,
          callbackUrl: '/',
          idpInitiatedCallbackUrl: '/',
          idpMetadata,
          spMetadata: { entityID: sp.entityId },
          wantAssertionsSigned: !config.allowUnsignedAssertions,
          identifierFormat: EMAIL_FORMAT,
          mapping: groupsMapping,
        },
      },
    ],

    domainVerification: { enabled: true },
    saml: {
      enableInResponseToValidation: true,
      allowIdpInitiated: false,
      requireTimestamps: true,
      clockSkew: 2 * 60 * 1000,
      enableSingleLogout: false,
    },
    provisionUserOnEveryLogin: true,
    provisionUser: async ({ user, userInfo }) => {
      const groups = groupsFromAttribute(userInfo.groups)

      if (groups) await deps.applyGroups(user.id, groups)
    },
  }
}
