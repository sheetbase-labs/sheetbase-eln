import { env } from '#/env.server'

import type { ModelProvider } from '../ai-gateway'
import {
  createModelProvider,
  estimatedMicrousdPerToken,
  parseProviderProfiles,
  toPublicProviderProfile,
} from './profiles'
import { AiProviderError } from './types'
import type { ProviderDeps, ProviderProfile } from './types'
import type { PublicProviderProfile } from './profiles'

export interface ProviderConfiguration {
  profiles: ProviderProfile[]

  error: string | null
}

export function getProviderConfiguration(): ProviderConfiguration {
  try {
    return {
      profiles: parseProviderProfiles(env.AI_PROVIDER_PROFILES),
      error: null,
    }
  } catch (error) {
    return {
      profiles: [],
      error:
        error instanceof AiProviderError
          ? error.message
          : 'AI provider configuration is invalid',
    }
  }
}

function keyAvailable(profile: ProviderProfile): boolean {
  if (!profile.apiKeyEnv) return true
  const value = process.env[profile.apiKeyEnv]

  return value !== undefined && value.trim() !== ''
}

export interface PublicProviderConfiguration {
  profiles: PublicProviderProfile[]
  error: string | null
}

export function getPublicProviderProfiles(): PublicProviderConfiguration {
  const configuration = getProviderConfiguration()

  return {
    profiles: configuration.profiles.map((profile) =>
      toPublicProviderProfile(profile, keyAvailable(profile)),
    ),
    error: configuration.error,
  }
}

export interface ResolvedProvider {
  provider: ModelProvider
  profile: ProviderProfile
  estimatedMicrousdPerToken: number
}

export function resolveProvider(
  profileId: string,
  deps: ProviderDeps = {},
): ResolvedProvider {
  const configuration = getProviderConfiguration()

  if (configuration.error) {
    throw new AiProviderError('config_invalid', configuration.error, {
      providerId: profileId,
    })
  }

  const profile = configuration.profiles.find((entry) => entry.id === profileId)

  if (!profile) {
    throw new AiProviderError(
      'config_invalid',
      `Provider profile '${profileId}' is not configured on this deployment`,
      { providerId: profileId },
    )
  }

  const apiKey = profile.apiKeyEnv
    ? process.env[profile.apiKeyEnv]?.trim().replace(/^(["'])(.*)\1$/, '$2')
    : undefined

  return {
    provider: createModelProvider(profile, apiKey, deps),
    profile,
    estimatedMicrousdPerToken: estimatedMicrousdPerToken(profile.pricing),
  }
}
