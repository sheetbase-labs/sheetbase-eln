import { describe, expect, it } from 'vitest'

import { relaxSignedRequestFlag } from './saml-config'

describe('relaxSignedRequestFlag', () => {
  it('says false where the provider asks for signed requests', () => {
    const keycloak =
      '<md:IDPSSODescriptor WantAuthnRequestsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">'

    expect(relaxSignedRequestFlag(keycloak)).toBe(
      '<md:IDPSSODescriptor WantAuthnRequestsSigned="false" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">',
    )
  })

  it('leaves other metadata alone', () => {
    const okta = '<IDPSSODescriptor WantAuthnRequestsSigned="false">'
    const entra = '<IDPSSODescriptor protocolSupportEnumeration="x">'

    expect(relaxSignedRequestFlag(okta)).toBe(okta)
    expect(relaxSignedRequestFlag(entra)).toBe(entra)
  })
})
