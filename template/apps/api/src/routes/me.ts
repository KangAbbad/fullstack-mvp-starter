import {
  AVATAR_MAX_BYTES,
  BearerAuthorizationDTOSchema,
  MeResponseDTOSchema,
  mePath,
  type MeResponseDTO,
} from '@starter/shared/auth'
import {
  ATTACHMENT_IMAGE_MIME_TYPES,
  UpdateProfileRequestBodyDTOSchema,
} from '@starter/shared/contracts'
import { Hono, type Context } from 'hono'
import { invalidatePrincipalCache } from '../auth/jwt'
import { buildAvatarFields, type AppRepository, type UserAvatarRecord } from '../db/types'
import type { ApiEnv } from '../env'
import { RepositoryError, errorBody, formatZodError } from '../http/errors'
import { messagesOf, repositoryErrorMessage, repositoryErrorStatus } from '../http/messages'
import {
  createAvatarObjectKey,
  resolveAttachmentStorage,
  type AttachmentStorage,
} from '../storage/r2'
import {
  AttachmentValidationError,
  detectAttachmentMimeType,
  prepareAttachmentPayload,
} from '../storage/webp'
import { actorFromContext } from './core'

function isAllowedAvatarMimeType(value: string): boolean {
  return (ATTACHMENT_IMAGE_MIME_TYPES as readonly string[]).includes(value)
}

async function authenticatePrincipal(
  c: Context<ApiEnv>,
): Promise<{ ok: true; principal: MeResponseDTO } | { ok: false; response: Response }> {
  const messages = messagesOf(c)
  const header = c.req.header('Authorization')
  if (!header) {
    return {
      ok: false,
      response: c.json(errorBody('unauthorized', messages.api.unauthorized), 401),
    }
  }

  const parsed = BearerAuthorizationDTOSchema.safeParse(header)
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json(errorBody('unauthorized', messages.api.unauthorized), 401),
    }
  }

  const token = parsed.data.replace(/^Bearer\s+/, '')
  const principal = await c.get('verifyAccessToken')(token)
  if (!principal) {
    return {
      ok: false,
      response: c.json(errorBody('unauthorized', messages.api.unauthorized), 401),
    }
  }

  c.set('principal', principal)
  return { ok: true, principal }
}

async function resolveMeContext(
  c: Context<ApiEnv>,
  options: { requireStorage: true },
): Promise<
  | {
      ok: true
      principal: MeResponseDTO
      repository: AppRepository
      storage: AttachmentStorage
    }
  | { ok: false; response: Response }
>
async function resolveMeContext(
  c: Context<ApiEnv>,
  options?: { requireStorage?: false },
): Promise<
  | {
      ok: true
      principal: MeResponseDTO
      repository: AppRepository
      storage: AttachmentStorage | null
    }
  | { ok: false; response: Response }
>
async function resolveMeContext(
  c: Context<ApiEnv>,
  options?: { requireStorage?: boolean },
): Promise<
  | {
      ok: true
      principal: MeResponseDTO
      repository: AppRepository
      storage: AttachmentStorage | null
    }
  | { ok: false; response: Response }
> {
  const auth = await authenticatePrincipal(c)
  if (!auth.ok) return auth

  const repository = c.var.repository
  if (!repository) {
    return {
      ok: false,
      response: c.json(
        errorBody('database_unavailable', messagesOf(c).api.databaseUnavailable),
        503,
      ),
    }
  }

  const storage = resolveAttachmentStorage(c.env, c.var.storage)
  if (options?.requireStorage && !storage) {
    return {
      ok: false,
      response: c.json(errorBody('internal_error', messagesOf(c).avatar.storageUnavailable), 503),
    }
  }

  return { ok: true, principal: auth.principal, repository, storage }
}

function toMeResponse({
  principal,
  record,
}: {
  principal: MeResponseDTO
  record: UserAvatarRecord
}): MeResponseDTO {
  return MeResponseDTOSchema.parse({
    user: {
      id: record.userId,
      email: record.email,
      fullName: record.fullName,
      ...buildAvatarFields({
        avatarPreset: record.avatarPreset,
        avatarObjectKey: record.avatarObjectKey,
      }),
    },
    memberships: principal.memberships,
    activeOrganizationId: principal.activeOrganizationId,
  })
}

async function deleteAvatarObjectSafely({
  storage,
  key,
}: {
  storage: AttachmentStorage | null
  key: string | null
}) {
  if (!key || !storage) return
  try {
    await storage.delete(key)
  } catch (error) {
    console.error('[api] Failed to clean up avatar object in storage', error)
  }
}

export const meRoutes = new Hono<ApiEnv>()

meRoutes.get(mePath, async (c) => {
  const auth = await authenticatePrincipal(c)
  if (!auth.ok) return auth.response

  const body = MeResponseDTOSchema.safeParse(auth.principal)
  if (!body.success) {
    return c.json(errorBody('internal_error', messagesOf(c).api.internal), 500)
  }

  return c.json(body.data)
})

meRoutes.patch(mePath, async (c) => {
  const ctx = await resolveMeContext(c)
  if (!ctx.ok) return ctx.response

  let rawBody: unknown
  try {
    rawBody = await c.req.json()
  } catch {
    return c.json(errorBody('validation_error', messagesOf(c).api.validation), 400)
  }

  const parsed = UpdateProfileRequestBodyDTOSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json(
      errorBody(
        'validation_error',
        `${messagesOf(c).api.validation} ${formatZodError(parsed.error)}`,
      ),
      400,
    )
  }

  const clearCustomAvatar = Boolean(parsed.data.avatarPreset)

  let updated
  try {
    updated = await ctx.repository.updateUserProfile(
      ctx.principal.user.id,
      {
        ...parsed.data,
        clearCustomAvatar,
      },
      actorFromContext(c),
    )
  } catch (error) {
    if (error instanceof RepositoryError) {
      return c.json(
        errorBody(error.code, repositoryErrorMessage(messagesOf(c), error)),
        repositoryErrorStatus(error),
      )
    }
    throw error
  }

  if (!updated) {
    return c.json(errorBody('not_found', messagesOf(c).api.notFound), 404)
  }

  if (clearCustomAvatar && updated.previousAvatarObjectKey) {
    await deleteAvatarObjectSafely({
      storage: ctx.storage,
      key: updated.previousAvatarObjectKey,
    })
  }

  invalidatePrincipalCache(ctx.principal.user.id)
  return c.json(toMeResponse({ principal: ctx.principal, record: updated.user }))
})

meRoutes.post(`${mePath}/avatar`, async (c) => {
  const ctx = await resolveMeContext(c, { requireStorage: true })
  if (!ctx.ok) return ctx.response

  let formBody: Record<string, unknown>
  try {
    formBody = await c.req.parseBody()
  } catch {
    return c.json(errorBody('validation_error', messagesOf(c).api.validation), 400)
  }

  const uploaded = formBody.file
  if (!(uploaded instanceof File)) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.fileRequired), 400)
  }
  if (uploaded.size === 0) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.fileEmpty), 400)
  }
  if (uploaded.size > AVATAR_MAX_BYTES) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.tooLarge), 400)
  }

  const declaredMime = uploaded.type.trim().toLowerCase()
  if (declaredMime.length > 0 && !isAllowedAvatarMimeType(declaredMime)) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.mimeType), 400)
  }

  const rawBytes = new Uint8Array(await uploaded.arrayBuffer())
  const detectedMime = detectAttachmentMimeType(rawBytes)
  if (!detectedMime || !isAllowedAvatarMimeType(detectedMime)) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.mimeType), 400)
  }

  const rawFileName = uploaded.name.trim().split(/[/\\]/).pop()?.slice(0, 180) ?? 'avatar'
  let prepared
  try {
    prepared = await prepareAttachmentPayload({
      fileName: rawFileName,
      bytes: rawBytes,
      declaredMimeType: uploaded.type,
      images: c.env?.IMAGES,
    })
  } catch (error) {
    if (error instanceof AttachmentValidationError) {
      return c.json(errorBody('validation_error', messagesOf(c).avatar.mimeType), 400)
    }
    throw error
  }

  if (prepared.mimeType !== 'image/webp' || prepared.sizeBytes > AVATAR_MAX_BYTES) {
    return c.json(errorBody('validation_error', messagesOf(c).avatar.mimeType), 400)
  }

  const objectKey = createAvatarObjectKey({ userId: ctx.principal.user.id })
  await ctx.storage.put(objectKey, prepared.bytes, {
    contentType: 'image/webp',
    customMetadata: {
      userId: ctx.principal.user.id,
    },
  })

  let updated
  try {
    updated = await ctx.repository.setUserAvatarObjectKey(
      ctx.principal.user.id,
      objectKey,
      actorFromContext(c),
    )
  } catch (error) {
    await deleteAvatarObjectSafely({ storage: ctx.storage, key: objectKey })
    throw error
  }

  if (!updated) {
    await deleteAvatarObjectSafely({ storage: ctx.storage, key: objectKey })
    return c.json(errorBody('not_found', messagesOf(c).api.notFound), 404)
  }

  if (updated.previousAvatarObjectKey && updated.previousAvatarObjectKey !== objectKey) {
    await deleteAvatarObjectSafely({
      storage: ctx.storage,
      key: updated.previousAvatarObjectKey,
    })
  }

  invalidatePrincipalCache(ctx.principal.user.id)
  return c.json(toMeResponse({ principal: ctx.principal, record: updated.user }))
})

meRoutes.delete(`${mePath}/avatar`, async (c) => {
  const ctx = await resolveMeContext(c, { requireStorage: true })
  if (!ctx.ok) return ctx.response

  const updated = await ctx.repository.setUserAvatarObjectKey(
    ctx.principal.user.id,
    null,
    actorFromContext(c),
  )
  if (!updated) {
    return c.json(errorBody('not_found', messagesOf(c).api.notFound), 404)
  }

  await deleteAvatarObjectSafely({
    storage: ctx.storage,
    key: updated.previousAvatarObjectKey,
  })
  invalidatePrincipalCache(ctx.principal.user.id)
  return c.json(toMeResponse({ principal: ctx.principal, record: updated.user }))
})

meRoutes.get(`${mePath}/avatar`, async (c) => {
  const ctx = await resolveMeContext(c, { requireStorage: true })
  if (!ctx.ok) return ctx.response

  const record = await ctx.repository.getUserAvatar(ctx.principal.user.id)
  if (!record?.avatarObjectKey) {
    return c.json(errorBody('not_found', messagesOf(c).api.notFound), 404)
  }

  const stored = await ctx.storage.get(record.avatarObjectKey)
  if (!stored) {
    return c.json(errorBody('not_found', messagesOf(c).api.notFound), 404)
  }

  return new Response(stored.body, {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
})
