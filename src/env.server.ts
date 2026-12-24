import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

import { bundledMigrationVersion } from '#/lib/bundled-migration.server'
import { validateDeploymentConfig } from '#/lib/deployment-config'
import { DEFAULT_DEV_USER_ID } from '#/lib/dev-identity'

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().url(),
    FORMULA_DATABASE_URL: z.string().url(),

    PIPELINE_SANDBOX_DATABASE_URL: z.string().url().optional(),

    PIPELINE_MANIFEST_SIGNING_KEY: z.string().min(1).optional(),

    AI_PROVIDER_PROFILES: z.string().optional(),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.string().url().default('http://localhost:3000'),

    GITHUB_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_CLIENT_SECRET: z.string().min(1).optional(),

    OIDC_ISSUER_URL: z.string().url().optional(),
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    OIDC_PROVIDER_NAME: z.string().min(1).default('Company SSO'),

    OIDC_GROUPS_CLAIM: z.string().min(1).optional(),
    OIDC_EXTRA_SCOPES: z.string().optional(),

    SAML_PROVIDER_NAME: z.string().min(1).default('Company SSO'),
    SAML_IDP_METADATA: z.string().optional(),
    SAML_IDP_ENTITY_ID: z.string().optional(),
    SAML_IDP_SSO_URL: z.string().url().optional(),
    SAML_IDP_CERT: z.string().optional(),
    SAML_EMAIL_DOMAINS: z.string().optional(),
    SAML_SP_ENTITY_ID: z.string().optional(),
    SAML_EMAIL_ATTRIBUTE: z.string().optional(),
    SAML_NAME_ATTRIBUTE: z.string().optional(),
    SAML_GROUPS_ATTRIBUTE: z.string().optional(),
    SAML_ALLOW_UNSIGNED_ASSERTIONS: z.enum(['true', 'false']).optional(),

    EMAIL_LOGIN_ENABLED: z.enum(['true', 'false']).default('false'),
    EMAIL_LOGIN_ALLOWED_DOMAINS: z.string().optional(),

    POSTGREST_URL: z.string().url().default('http://localhost:3001'),

    POSTGREST_ADMIN_URL: z.string().url().default('http://localhost:3002'),
    PGRST_JWT_SECRET: z.string().min(32),

    FILE_STORAGE_BACKEND: z
      .enum(['database', 'local', 's3'])
      .default('database'),
    FILE_STORAGE_DIR: z.string().default('./.storage/objects'),

    FILE_STORAGE_S3_BUCKET: z.string().min(1).optional(),
    FILE_STORAGE_S3_ENDPOINT: z.string().url().optional(),
    FILE_STORAGE_S3_REGION: z.string().min(1).default('us-east-1'),
    FILE_STORAGE_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    FILE_STORAGE_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),

    FILE_STORAGE_S3_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    FILE_STORAGE_S3_PREFIX: z.string().default(''),

    SHEETBASE_BACKUP_S3_BUCKET: z.string().min(1).optional(),
    SHEETBASE_BACKUP_S3_ENDPOINT: z.string().url().optional(),
    SHEETBASE_BACKUP_S3_REGION: z.string().min(1).default('us-east-1'),
    SHEETBASE_BACKUP_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    SHEETBASE_BACKUP_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    SHEETBASE_BACKUP_S3_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    SHEETBASE_BACKUP_S3_PREFIX: z.string().default(''),

    SHEETBASE_ENV: z
      .enum(['development', 'test', 'staging', 'production'])
      .default('development'),
    SHEETBASE_SECRET_SOURCE: z
      .enum(['local-env', 'vps-local', 'secret-manager'])
      .default('local-env'),
    SHEETBASE_ARTIFACT_VERSION: z.string().min(1).default('local'),
    SHEETBASE_ARTIFACT_DIGEST: z.string().min(1).default('untracked'),
    SHEETBASE_EXPECTED_MIGRATION: z.string().min(1).default('untracked'),

    SHEETBASE_DEV_AUTH_FREE: z
      .union([
        z.boolean(),
        z.enum(['true', 'false']).transform((v) => v === 'true'),
      ])
      .default(false),

    /** Lets the plugin live link run on a development machine that signs you in automatically. */
    SHEETBASE_LIVE_LINK_THIS_MACHINE: z
      .union([
        z.boolean(),
        z.enum(['true', 'false']).transform((v) => v === 'true'),
      ])
      .default(false),

    SHEETBASE_COLLABORATION: z.enum(['on', 'off']).default('on'),

    SHEETBASE_METRICS_TOKEN: z.string().min(32).optional(),

    SHEETBASE_RATE_LIMIT_MAX: z.coerce
      .number()
      .int()
      .min(10)
      .max(100_000)
      .default(600),
    SHEETBASE_RATE_LIMIT_SESSION_MAX: z.coerce
      .number()
      .int()
      .min(10)
      .max(1_000_000)
      .default(3_000),
    SHEETBASE_RATE_LIMIT_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3_600)
      .default(60),

    SHEETBASE_SQL_HOST: z.string().min(1).optional(),

    OFFICE_EDITOR_URL: z.string().url().optional(),

    OFFICE_EDITOR_WOPI_HOST_URL: z.string().url().optional(),
    SHEETBASE_SQL_PORT: z.coerce
      .number()
      .int()
      .min(1)
      .max(65_535)
      .default(5432),
    SHEETBASE_SQL_DATABASE: z.string().min(1).default('sheetbase'),
    SHEETBASE_DEV_USER_ID: z.string().uuid().default(DEFAULT_DEV_USER_ID),
    SHEETBASE_DEV_USER_NAME: z.string().min(1).optional(),
    SHEETBASE_DEV_USER_EMAIL: z.string().email().optional(),

    SHEETBASE_WORKSPACE_STORAGE_QUOTA_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .optional(),
    SHEETBASE_WORKSPACE_SEAT_LIMIT: z.coerce
      .number()
      .int()
      .positive()
      .optional(),

    PUSH_VAPID_SUBJECT: z.string().min(1).optional(),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})

export function getDeploymentConfig() {
  return validateDeploymentConfig({
    SHEETBASE_ENV: env.SHEETBASE_ENV,
    SHEETBASE_SECRET_SOURCE: env.SHEETBASE_SECRET_SOURCE,
    SHEETBASE_ARTIFACT_VERSION: env.SHEETBASE_ARTIFACT_VERSION,
    SHEETBASE_ARTIFACT_DIGEST: env.SHEETBASE_ARTIFACT_DIGEST,

    SHEETBASE_EXPECTED_MIGRATION:
      env.SHEETBASE_EXPECTED_MIGRATION !== 'untracked'
        ? env.SHEETBASE_EXPECTED_MIGRATION
        : (bundledMigrationVersion() ?? 'untracked'),
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    DATABASE_URL: env.DATABASE_URL,
    POSTGREST_URL: env.POSTGREST_URL,
    POSTGREST_ADMIN_URL: env.POSTGREST_ADMIN_URL,
    EMAIL_LOGIN_ENABLED: env.EMAIL_LOGIN_ENABLED,
    EMAIL_LOGIN_ALLOWED_DOMAINS: env.EMAIL_LOGIN_ALLOWED_DOMAINS,
    SMTP_HOST: process.env.SMTP_HOST,
    GITHUB_CLIENT_ID: env.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
    OIDC_ISSUER_URL: env.OIDC_ISSUER_URL,
    OIDC_CLIENT_ID: env.OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET: env.OIDC_CLIENT_SECRET,
    SHEETBASE_DEV_AUTH_FREE: env.SHEETBASE_DEV_AUTH_FREE,
  })
}
