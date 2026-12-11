import { authOutcome } from './auth-outcome'
import { logger } from './logger'
import { annotateRequest } from './request-log'
import { passkey as passkeyPlugin } from '@better-auth/passkey'
import { betterAuth } from 'better-auth'
import type { BetterAuthPlugin } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { sso } from '@better-auth/sso'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { genericOAuth } from 'better-auth/plugins/generic-oauth'
import { magicLink } from 'better-auth/plugins/magic-link'
import { twoFactor as twoFactorPlugin } from 'better-auth/plugins/two-factor'
import { eq, sql } from 'drizzle-orm'
import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'

import { db } from '#/db/client.server'
import {
  account,
  passkey,
  session,
  ssoProvider,
  twoFactor,
  user,
  verification,
} from '#/db/schema'
import { env } from '#/env.server'
import type { OidcConfig, SamlConfig } from '#/lib/auth-methods'
import {
  OIDC_PROVIDER_ID,
  SAML_PROVIDER_ID,
  mayCreateByEmailLink,
  parseAllowedDomains,
  readAuthMethods,
  readOidcConfig,
  readSamlConfig,
} from '#/lib/auth-methods'
import { applyIdpGroups } from '#/lib/idp-groups.server'
import { samlPluginOptions } from '#/lib/saml-config'
import {
  createSmtpTransport,
  readSmtpConfig,
} from '#/lib/email-delivery.server'
import {
  bootstrapWorkspaceForUser,
  joinWorkspaceByEmailDomain,
} from '#/lib/bootstrap'
import { safeNextPath } from '#/lib/sign-in-redirect'
import {
  DEFAULT_GROUPS_CLAIM,
  groupsFromProfile,
  holdGroups,
  takeGroups,
} from '#/lib/idp-groups'
import {
  REGULATED_IDLE_SECONDS,
  WORKING_DAY_IDLE_SECONDS,
  sessionIdleSeconds,
} from '#/lib/session-idle'
import { getDevSession, isDevAuthFreeEnabled } from '#/lib/dev-auth'
import type { AppSession } from '#/lib/dev-auth'

const passkeyReplySchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  userId: z.string().optional(),
})

const passkeyRequestBodySchema = z.object({ id: z.string().optional() })

const failedReplySchema = z.object({ statusCode: z.unknown() })

const ssoSignInBodySchema = z.object({ providerId: z.string().optional() })

const returnedHeadersSchema = z.object({ headers: z.instanceof(Headers) })

const authSchema = {
  user,
  session,
  account,
  verification,
  twoFactor,
  passkey,
  ssoProvider,
}

const passwordRecovery = new AsyncLocalStorage<{
  userId: string
  email: string
  redeem: (token: string) => Promise<void>
}>()

export interface AuthDeps {
  oidc?: OidcConfig | null
  saml?: SamlConfig | null
  emailLink?: boolean
  emailLinkAllowedDomains?: string[]
  sendEmail?: (message: {
    to: string
    subject: string
    body: string
  }) => Promise<void>
}

async function sendConfiguredEmail(message: {
  to: string
  subject: string
  body: string
}) {
  const config = readSmtpConfig()

  if (!config) return
  await (await createSmtpTransport(config)).send(message)
}

function twoFactorWithEmailLink() {
  const plugin = twoFactorPlugin({
    issuer: 'Sheetbase',

    allowPasswordless: true,

    totpOptions: { digits: 6, period: 30 },
  })

  const challenge = plugin.hooks.after[0]

  return {
    ...plugin,
    hooks: {
      after: [
        ...plugin.hooks.after,
        {
          matcher: (context: { path?: string }) =>
            context.path === '/magic-link/verify',
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.context.newSession?.user.twoFactorEnabled) return

            const held = returnedHeadersSchema.parse(
              await challenge.handler({
                ...ctx,
                returnHeaders: true,
              }),
            )

            const next = safeNextPath(ctx.query?.callbackURL)

            const redirect = ctx.redirect(
              `/sign-in/two-factor${next ? `?next=${encodeURIComponent(next)}` : ''}`,
            )

            const headers = new Headers(redirect.headers)

            for (const cookie of held.headers.getSetCookie()) {
              headers.append('set-cookie', cookie)
            }

            redirect.headers = headers
            throw redirect
          }),
        },
      ],
    },
  }
}

export function createAuth(database: typeof db = db, deps: AuthDeps = {}) {
  const socialProviders =
    env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? {
          github: {
            clientId: env.GITHUB_CLIENT_ID,
            clientSecret: env.GITHUB_CLIENT_SECRET,
          },
        }
      : {}

  const oidc = deps.oidc === undefined ? readOidcConfig(env) : deps.oidc

  const emailLink =
    deps.emailLink ??
    readAuthMethods({ ...env, SMTP_HOST: process.env.SMTP_HOST }).emailLink

  const allowedDomains =
    deps.emailLinkAllowedDomains ??
    parseAllowedDomains(env.EMAIL_LOGIN_ALLOWED_DOMAINS)

  const sendEmail = deps.sendEmail ?? sendConfiguredEmail

  const plugins: BetterAuthPlugin[] = [
    twoFactorWithEmailLink(),

    passkeyPlugin({
      rpID: new URL(env.BETTER_AUTH_URL).hostname,
      rpName: 'Sheetbase',
      origin: new URL(env.BETTER_AUTH_URL).origin,
    }),
  ]

  if (oidc) {
    plugins.push(
      genericOAuth({
        config: [
          {
            providerId: OIDC_PROVIDER_ID,
            discoveryUrl: `${oidc.issuerUrl}/.well-known/openid-configuration`,
            clientId: oidc.clientId,
            clientSecret: oidc.clientSecret,
            scopes: ['openid', 'email', 'profile', ...(oidc.extraScopes ?? [])],
            pkce: true,
            requireIdTokenVerification: true,
            // Signing out also ends the provider's session. Without a place to
            // come back to, the person is left on the provider's "you are
            // logged out" page.
            postLogoutRedirectURI: '/sign-in',

            mapProfileToUser: (profile) => {
              const groups = groupsFromProfile(
                profile,
                oidc.groupsClaim ?? DEFAULT_GROUPS_CLAIM,
              )

              const email = z.string().safeParse(profile.email)

              if (groups && email.success) {
                holdGroups(email.data, groups)
              }

              return {}
            },
          },
        ],
      }),
    )
  }

  const saml = deps.saml === undefined ? readSamlConfig(env) : deps.saml

  if (saml) {
    plugins.push(
      sso(
        samlPluginOptions(saml, {
          baseUrl: env.BETTER_AUTH_URL,

          applyGroups: (userId, groups) =>
            applyIdpGroups(database, userId, groups),
        }),
      ),
    )
  }

  if (emailLink) {
    plugins.push(
      magicLink({
        expiresIn: 60 * 10,
        storeToken: 'hashed',
        sendMagicLink: async ({ email, url }) => {
          const known = await database
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, email.toLowerCase()))
            .limit(1)

          if (
            known.length === 0 &&
            !mayCreateByEmailLink(email, allowedDomains)
          ) {
            return
          }

          await sendEmail({
            to: email,
            subject: 'Your Sheetbase sign-in link',
            body: [
              'Use this link to sign in to Sheetbase. It works once and expires in 10 minutes.',
              '',
              url,
              '',
              'If you did not ask to sign in, ignore this email; nothing was changed.',
            ].join('\n'),
          })
        },
      }),
    )
  }

  return betterAuth({
    plugins,

    logger: {
      level: 'warn',
      log: (level, message) => {
        logger[level]('better-auth', { detail: message })
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path.startsWith('/callback/') &&
          ctx.params?.id === OIDC_PROVIDER_ID &&
          ctx.context.newSession
        ) {
          const { id, email } = ctx.context.newSession.user
          const groups = takeGroups(email)

          if (groups) await applyIdpGroups(database, id, groups)
        }

        if (
          ctx.path === '/passkey/verify-registration' ||
          ctx.path === '/passkey/delete-passkey'
        ) {
          try {
            const result: unknown = ctx.context.returned

            const failed =
              result instanceof Error ||
              failedReplySchema.safeParse(result).success

            const added = ctx.path === '/passkey/verify-registration'
            const body = passkeyRequestBodySchema.catch({}).parse(ctx.body)
            const made = passkeyReplySchema.catch({}).parse(result)

            const userId = ctx.context.session?.user.id ?? made.userId
            const passkeyId = added ? made.id : body.id

            if (!failed && userId !== undefined && passkeyId !== undefined) {
              await database.execute(
                sql`select internal.record_passkey_event(${userId}, ${added ? 'added' : 'removed'}, ${passkeyId}, ${made.name ?? null})`,
              )
            }
          } catch (error) {
            logger.warn('passkey event could not be recorded', {
              error: error instanceof Error ? error.message : String(error),
            })
          }
        }

        const returned: unknown = ctx.context.returned

        const annotation: Parameters<typeof annotateRequest>[0] = {
          auth_flow: {
            path: ctx.path,
            outcome: authOutcome(returned),
          },
        }

        if (ctx.context.newSession) {
          annotation.user = { id: ctx.context.newSession.user.id }
        }

        annotateRequest(annotation)
      }),
    },
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, { provider: 'pg', schema: authSchema }),
    socialProviders,

    session: {
      expiresIn: WORKING_DAY_IDLE_SECONDS,
      updateAge: 60 * 5,
    },
    emailAndPassword: {
      enabled: false,
      resetPasswordTokenExpiresIn: 300,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: target, token }) => {
        const operation = passwordRecovery.getStore()

        if (
          !operation ||
          operation.userId !== target.id ||
          operation.email !== target.email
        ) {
          throw new Error(
            'Independent password recovery authorization required',
          )
        }

        await operation.redeem(token)
      },
    },

    disabledPaths: [
      '/sso/register',
      '/sso/providers',
      '/sso/get-provider',
      '/sso/update-provider',
      '/sso/delete-provider',
      '/sso/request-domain-verification',
      '/sso/verify-domain',
      '/verify-password',
      '/change-password',
      '/request-password-reset',
      '/reset-password',
      '/sign-in/email',
      '/sign-up/email',
    ],
    databaseHooks: {
      session: {
        create: {
          before: async (created) => ({
            data: {
              ...created,
              expiresAt: new Date(
                Date.now() +
                  (await sessionIdleSeconds(database, created.userId)) * 1000,
              ),
            },
          }),
        },
        update: {
          before: async (changes, context) => {
            const refreshed = context?.context.session?.session

            if (!changes.expiresAt) return

            const seconds = refreshed?.userId
              ? await sessionIdleSeconds(database, refreshed.userId)
              : REGULATED_IDLE_SECONDS

            return {
              data: {
                ...changes,
                expiresAt: new Date(Date.now() + seconds * 1000),
              },
            }
          },
        },
      },
      user: {
        create: {
          before: async (created, context) => {
            const path = context?.path

            if (!saml || !path?.startsWith('/sso/saml2/sp/acs/')) return

            if (!mayCreateByEmailLink(created.email, saml.emailDomains)) {
              throw new APIError('FORBIDDEN', {
                code: 'saml_domain_not_allowed',
                message: 'That address is not one this sign-in speaks for.',
              })
            }

            // The administrator named this domain as one the provider speaks
            // for, so its addresses are verified. Without this a SAML account
            // stayed unverified and could never join its workspace by domain.
            return { data: { ...created, emailVerified: true } }
          },

          after: async (createdUser) => {
            await joinWorkspaceByEmailDomain(database, createdUser.id)
            await bootstrapWorkspaceForUser(database, {
              id: createdUser.id,
              name: createdUser.name,
            })
          },
        },
      },
    },
    advanced: {
      useSecureCookies: true,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
      },
    },
    onAPIError: {
      errorURL: '/sign-in',
    },
  })
}

export const auth = createAuth()

export async function recoverSigningPassword(
  input: { userId: string; email: string; newPassword: string },
  instance = auth,
): Promise<void> {
  const outcome = { completed: false }
  await passwordRecovery.run(
    {
      userId: input.userId,
      email: input.email,
      redeem: async (token) => {
        await instance.api.resetPassword({
          body: { token, newPassword: input.newPassword },
        })
        outcome.completed = true
      },
    },
    async () => {
      await instance.api.requestPasswordReset({ body: { email: input.email } })
    },
  )

  if (!outcome.completed) throw new Error('Password recovery did not complete')
}

async function isAllowedSsoRequest(
  request: Request,
  pathname: string,
): Promise<boolean> {
  if (pathname === '/api/auth/sign-in/sso') {
    if (request.method !== 'POST') return false

    try {
      const body = ssoSignInBodySchema.safeParse(await request.clone().json())

      return body.success && body.data.providerId === SAML_PROVIDER_ID
    } catch {
      return false
    }
  }

  if (!pathname.startsWith('/api/auth/sso/')) return true

  if (pathname === '/api/auth/sso/saml2/sp/acs/' + SAML_PROVIDER_ID) {
    return request.method === 'POST'
  }

  if (pathname === '/api/auth/sso/saml2/sp/metadata') {
    return (
      request.method === 'GET' &&
      new URL(request.url).searchParams.get('providerId') === SAML_PROVIDER_ID
    )
  }

  return false
}

export async function handleAuthRequest(
  request: Request,
  instance: Pick<typeof auth, 'handler'> = auth,
): Promise<Response> {
  let pathname: string

  try {
    pathname = decodeURIComponent(new URL(request.url).pathname).replace(
      /\/+/g,
      '/',
    )
  } catch {
    return new Response(null, { status: 404 })
  }

  if (pathname.startsWith('/api/auth/reset-password/')) {
    return new Response(null, { status: 404 })
  }

  if (!(await isAllowedSsoRequest(request, pathname))) {
    return new Response(null, { status: 404 })
  }

  return instance.handler(request)
}

export async function getAppSession(
  headers: Headers,
): Promise<AppSession | null> {
  if (isDevAuthFreeEnabled()) {
    const devSession = await getDevSession(headers)
    annotateRequest({ user: { id: devSession.user.id } })

    return devSession
  }

  const appSession = await auth.api.getSession({ headers })

  if (!appSession) return null
  annotateRequest({ user: { id: appSession.user.id } })

  return {
    user: {
      id: appSession.user.id,
      name: appSession.user.name,
      email: appSession.user.email,
    },
    session: { id: appSession.session.id },
  }
}

export { isDevAuthFreeEnabled }

export const isGithubConfigured = Boolean(
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET,
)

export function getAuthMethods() {
  return readAuthMethods({ ...env, SMTP_HOST: process.env.SMTP_HOST })
}
