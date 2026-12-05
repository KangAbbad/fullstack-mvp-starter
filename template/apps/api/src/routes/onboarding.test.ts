import { randomUUID } from 'node:crypto'
import { getMessages } from '@starter/shared/i18n'
import type { MeResponseDTO } from '@starter/shared/auth'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth/jwt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth/jwt')>()
  return { ...actual, invalidatePrincipalCache: vi.fn(actual.invalidatePrincipalCache) }
})

import { createApp } from '../app'
import { invalidatePrincipalCache } from '../auth/jwt'
import { createMemoryRepository } from '../db/memory-repository'
import type { AppRepository } from '../db/types'

const authorization = { Authorization: 'Bearer test-token' }

function makePrincipal(overrides?: Partial<MeResponseDTO>): MeResponseDTO {
  const userId = randomUUID()
  return {
    user: {
      id: userId,
      email: 'new.user@example.com',
      fullName: 'New User',
      avatarPreset: 'preset-01',
      hasCustomAvatar: false,
      avatarUrl: '/avatars/preset-01.webp',
    },
    memberships: [],
    activeOrganizationId: null,
    ...overrides,
  }
}

function appFor(principal: MeResponseDTO, repository: AppRepository) {
  return createApp({ repository, verifyAccessToken: async () => principal })
}

beforeEach(() => {
  vi.mocked(invalidatePrincipalCache).mockClear()
})

describe('GET /me explicit onboarding state', () => {
  it('returns empty memberships without auto-provisioning an organization for a new user', async () => {
    const principal = makePrincipal()
    const repository = createMemoryRepository({
      users: [{ userId: principal.user.id, email: principal.user.email, fullName: 'New User' }],
    })
    const createOrg = vi.spyOn(repository, 'createOrganization')

    const res = await appFor(principal, repository).request('/me', { headers: authorization })

    expect(res.status).toBe(200)
    const body = (await res.json()) as MeResponseDTO
    expect(createOrg).not.toHaveBeenCalled()
    expect(body.memberships).toEqual([])
    expect(body.activeOrganizationId).toBeNull()
    expect(invalidatePrincipalCache).not.toHaveBeenCalled()
  })

  it('returns existing memberships unchanged without calling createOrganization', async () => {
    const organizationId = randomUUID()
    const principal = makePrincipal({
      memberships: [{ organizationId, organizationName: 'Existing', role: 'viewer' }],
      activeOrganizationId: organizationId,
    })
    const repository = createMemoryRepository()
    const createOrg = vi.spyOn(repository, 'createOrganization')

    const res = await appFor(principal, repository).request('/me', { headers: authorization })

    expect(res.status).toBe(200)
    const body = (await res.json()) as MeResponseDTO
    expect(createOrg).not.toHaveBeenCalled()
    expect(body.memberships).toEqual([
      { organizationId, organizationName: 'Existing', role: 'viewer' },
    ])
    expect(body.activeOrganizationId).toBe(organizationId)
  })
})

describe('POST /organizations', () => {
  it('creates an organization owned by the caller', async () => {
    const principal = makePrincipal()
    const repository = createMemoryRepository({
      users: [{ userId: principal.user.id, email: principal.user.email }],
    })

    const res = await appFor(principal, repository).request('/organizations', {
      method: 'POST',
      headers: { ...authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '  Acme Studio  ' }),
    })

    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ organizationName: 'Acme Studio', role: 'owner' })
    expect(invalidatePrincipalCache).toHaveBeenCalledWith(principal.user.id)
  })

  it('rejects an invalid name with a localized validation message', async () => {
    const principal = makePrincipal()
    const repository = createMemoryRepository()
    const app = appFor(principal, repository)
    const post = (body: unknown, env?: object) =>
      app.request(
        '/organizations',
        {
          method: 'POST',
          headers: { ...authorization, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        env,
      )

    const empty = await post({ name: '   ' })
    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({
      error: { code: 'validation_error', message: getMessages('id').organization.nameRequired },
    })

    const long = await post({ name: 'x'.repeat(121) }, { APP_LOCALE: 'en' })
    expect(long.status).toBe(400)
    expect(await long.json()).toEqual({
      error: { code: 'validation_error', message: getMessages('en').organization.nameTooLong },
    })
  })

  it('requires authentication', async () => {
    const app = createApp({ repository: createMemoryRepository() })
    const res = await app.request('/organizations', {
      method: 'POST',
      body: JSON.stringify({ name: 'Acme' }),
    })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({
      error: { code: 'unauthorized', message: getMessages('id').api.unauthorized },
    })
  })
})

describe('member routes', () => {
  const organizationId = randomUUID()
  const memberId = randomUUID()
  const memberUserId = randomUUID()
  const avatarKey = `avatars/${memberUserId}/avatar.webp`

  function ownerPrincipal() {
    return makePrincipal({
      memberships: [{ organizationId, organizationName: 'Org', role: 'owner' }],
      activeOrganizationId: organizationId,
    })
  }

  function bucketSpy() {
    const deleteObject = vi.fn(async () => undefined)
    return {
      deleteObject,
      env: { UPLOADS_BUCKET: { delete: deleteObject } as unknown as R2Bucket },
    }
  }

  function deleteWith(canDeleteAuthAccount: boolean, env: object) {
    const repository: AppRepository = {
      ...createMemoryRepository(),
      deleteMember: async () => ({
        status: 'deleted',
        userId: memberUserId,
        avatarObjectKey: avatarKey,
        canDeleteAuthAccount,
      }),
    }
    return appFor(ownerPrincipal(), repository).request(
      `/organizations/${organizationId}/members/${memberId}`,
      { method: 'DELETE', headers: authorization },
      env,
    )
  }

  it('keeps the R2 avatar when the user still belongs to another organization', async () => {
    const { deleteObject, env } = bucketSpy()
    const res = await deleteWith(false, env)
    expect(res.status).toBe(200)
    expect(deleteObject).not.toHaveBeenCalled()
    expect(invalidatePrincipalCache).toHaveBeenCalledWith(memberUserId)
  })

  it('deletes the R2 avatar only when the auth account is deleted', async () => {
    const { deleteObject, env } = bucketSpy()
    const res = await deleteWith(true, env)
    expect(res.status).toBe(200)
    expect(deleteObject).toHaveBeenCalledWith(avatarKey)
  })

  it('derives avatar safety from real membership counts in the memory repository', async () => {
    const otherOrganizationId = randomUUID()
    const sharedMemberId = randomUUID()
    const repository = createMemoryRepository({
      members: [
        {
          id: memberId,
          organizationId,
          userId: memberUserId,
          email: 'shared@example.com',
          fullName: 'Shared',
          role: 'viewer',
          avatarObjectKey: avatarKey,
        },
        {
          id: sharedMemberId,
          organizationId: otherOrganizationId,
          userId: memberUserId,
          email: 'shared@example.com',
          fullName: 'Shared',
          role: 'viewer',
          avatarObjectKey: avatarKey,
        },
      ],
    })
    const { deleteObject, env } = bucketSpy()
    const app = appFor(ownerPrincipal(), repository)
    const url = (id: string) => `/organizations/${organizationId}/members/${id}`

    const first = await app.request(
      url(memberId),
      { method: 'DELETE', headers: authorization },
      env,
    )
    expect(first.status).toBe(200)
    expect(deleteObject).not.toHaveBeenCalled()
    await expect(
      repository.deleteMember(otherOrganizationId, sharedMemberId),
    ).resolves.toMatchObject({ status: 'deleted', canDeleteAuthAccount: true })
  })

  it('invalidates the principal cache of a newly created member', async () => {
    const repository = createMemoryRepository()
    const res = await appFor(ownerPrincipal(), repository).request(
      `/organizations/${organizationId}/members`,
      {
        method: 'POST',
        headers: { ...authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'invitee@example.com',
          fullName: 'Invitee',
          password: 'Password123!',
          role: 'viewer',
        }),
      },
    )

    expect(res.status).toBe(201)
    const created = (await res.json()) as { userId: string }
    expect(invalidatePrincipalCache).toHaveBeenCalledWith(created.userId)
  })

  it('does not invalidate the cache when creating a member fails', async () => {
    const repository: AppRepository = {
      ...createMemoryRepository(),
      createMember: async () => {
        throw new (await import('../http/errors')).RepositoryError(
          'conflict',
          'Email sudah terdaftar',
        )
      },
    }
    const res = await appFor(ownerPrincipal(), repository).request(
      `/organizations/${organizationId}/members`,
      {
        method: 'POST',
        headers: { ...authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'dup@example.com',
          fullName: 'Dup',
          password: 'Password123!',
          role: 'viewer',
        }),
      },
      { APP_LOCALE: 'en' },
    )
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      error: { code: 'conflict', message: getMessages('en').member.emailExists },
    })
    expect(invalidatePrincipalCache).not.toHaveBeenCalled()
  })

  it('no longer exposes the removed finance endpoint', async () => {
    const res = await appFor(ownerPrincipal(), createMemoryRepository()).request('/finance/me', {
      headers: authorization,
    })
    expect(res.status).toBe(404)
  })
})
