import { randomUUID } from 'node:crypto'
import type {
  AuditActionDTO,
  AuditEntityTypeDTO,
  AuditLogDTO,
  MemberDTO,
} from '@starter/shared/contracts'
import { RepositoryError } from '../http/errors'
import {
  buildAvatarFields,
  jakartaDayStart,
  jakartaNextDayStart,
  normalizeAvatarPreset,
  sanitizeAuditRecord,
  type AppRepository,
  type AuditActor,
  type DeleteMemberResult,
  type UserAvatarRecord,
} from './types'

export type MemoryMemberSeed = {
  id?: string
  organizationId: string
  userId: string
  email: string
  fullName: string | null
  role: MemberDTO['role']
  avatarPreset?: MemberDTO['avatarPreset']
  avatarObjectKey?: string | null
}

export type MemoryUserSeed = {
  userId: string
  email: string
  fullName?: string | null
}

export function createMemoryRepository(seed?: {
  members?: MemoryMemberSeed[]
  users?: MemoryUserSeed[]
}): AppRepository {
  const users = new Map<string, UserAvatarRecord>()
  const organizations = new Map<string, string>()
  const activeOrganizations = new Map<string, string>()

  for (const item of seed?.users ?? []) {
    users.set(item.userId, {
      userId: item.userId,
      email: item.email,
      fullName: item.fullName ?? null,
      avatarPreset: 'preset-01',
      avatarObjectKey: null,
    })
  }
  const members = new Map<string, MemberDTO & { avatarObjectKey: string | null }>()
  const auditLogs: AuditLogDTO[] = []

  for (const item of seed?.members ?? []) {
    const id = item.id ?? randomUUID()
    const avatarPreset = normalizeAvatarPreset(item.avatarPreset)
    const avatarObjectKey = item.avatarObjectKey ?? null
    users.set(item.userId, {
      userId: item.userId,
      email: item.email,
      fullName: item.fullName,
      avatarPreset,
      avatarObjectKey,
    })
    members.set(id, {
      id,
      organizationId: item.organizationId,
      userId: item.userId,
      email: item.email,
      fullName: item.fullName,
      role: item.role,
      ...buildAvatarFields({
        avatarPreset,
        avatarObjectKey,
        organizationId: item.organizationId,
        userId: item.userId,
      }),
      avatarObjectKey,
    })
  }

  function recordAudit(input: {
    organizationId: string | null
    actor?: AuditActor
    action: AuditActionDTO
    entityType: AuditEntityTypeDTO
    entityId: string
    beforeData?: Record<string, unknown> | null
    afterData?: Record<string, unknown> | null
  }) {
    auditLogs.unshift({
      id: randomUUID(),
      organizationId: input.organizationId,
      actorUserId: input.actor?.userId ?? null,
      actorEmail: input.actor?.email ?? null,
      actorFullName: input.actor?.fullName ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeData: sanitizeAuditRecord(input.beforeData),
      afterData: sanitizeAuditRecord(input.afterData),
      metadata: null,
      createdAt: new Date().toISOString(),
    })
  }

  function createOrganizationFor(userId: string, name: string, actor?: AuditActor) {
    const user = users.get(userId)
    if (!user) throw new RepositoryError('not_found', 'Pengguna tidak ditemukan')

    const organizationId = randomUUID()
    const id = randomUUID()
    organizations.set(organizationId, name)
    members.set(id, {
      id,
      organizationId,
      userId,
      email: user.email,
      fullName: user.fullName,
      role: 'owner',
      ...buildAvatarFields({
        avatarPreset: user.avatarPreset,
        avatarObjectKey: user.avatarObjectKey,
        organizationId,
        userId,
      }),
      avatarObjectKey: user.avatarObjectKey,
    })
    const activeOrganizationId = activeOrganizations.get(userId) ?? organizationId
    activeOrganizations.set(userId, activeOrganizationId)
    recordAudit({
      organizationId,
      actor: actor ?? { userId },
      action: 'create',
      entityType: 'organization',
      entityId: organizationId,
      afterData: { id: organizationId, name },
    })
    return {
      membership: { organizationId, organizationName: name, role: 'owner' as const },
      activeOrganizationId,
    }
  }

  return {
    async createOrganization(userId, input, actor) {
      return createOrganizationFor(userId, input.name.trim(), actor)
    },

    async getUserAvatar(userId) {
      return users.get(userId) ?? null
    },

    async getOrganizationMemberAvatar(organizationId, userId) {
      const hasMembership = [...members.values()].some(
        (m) => m.organizationId === organizationId && m.userId === userId,
      )
      if (!hasMembership) return null
      return users.get(userId) ?? null
    },

    async updateUserProfile(userId, input, actor) {
      const existing = users.get(userId)
      if (!existing) return null
      const previousAvatarObjectKey = input.clearCustomAvatar ? existing.avatarObjectKey : null
      const updated: UserAvatarRecord = {
        ...existing,
        fullName: input.fullName !== undefined ? input.fullName : existing.fullName,
        email: input.email !== undefined ? input.email : existing.email,
        avatarPreset: input.avatarPreset !== undefined ? input.avatarPreset : existing.avatarPreset,
        avatarObjectKey: input.clearCustomAvatar ? null : existing.avatarObjectKey,
      }
      users.set(userId, updated)
      recordAudit({
        organizationId: null,
        actor,
        action: 'update',
        entityType: 'user_profile',
        entityId: userId,
        beforeData: existing,
        afterData: updated,
      })
      return { user: updated, previousAvatarObjectKey }
    },

    async setUserAvatarObjectKey(userId, objectKey, actor) {
      const existing = users.get(userId)
      if (!existing) return null
      const previousAvatarObjectKey = existing.avatarObjectKey
      const updated: UserAvatarRecord = { ...existing, avatarObjectKey: objectKey }
      users.set(userId, updated)
      recordAudit({
        organizationId: null,
        actor,
        action: 'update',
        entityType: 'user_profile',
        entityId: userId,
        beforeData: existing,
        afterData: updated,
      })
      return { user: updated, previousAvatarObjectKey }
    },

    async listMembers(organizationId) {
      return [...members.values()]
        .filter((m) => m.organizationId === organizationId)
        .map(({ avatarObjectKey: _ignored, ...rest }) => rest)
    },

    async createMember(organizationId, input, actor) {
      const emailLower = input.email.toLowerCase()
      const duplicate = [...members.values()].find(
        (m) => m.organizationId === organizationId && m.email.toLowerCase() === emailLower,
      )
      if (duplicate) {
        throw new RepositoryError('conflict', 'Email sudah terdaftar pada organisasi ini')
      }
      const userId = randomUUID()
      const id = randomUUID()
      const record: UserAvatarRecord = {
        userId,
        email: emailLower,
        fullName: input.fullName,
        avatarPreset: 'preset-01',
        avatarObjectKey: null,
      }
      users.set(userId, record)
      const member: MemberDTO & { avatarObjectKey: string | null } = {
        id,
        organizationId,
        userId,
        email: emailLower,
        fullName: input.fullName,
        role: input.role,
        ...buildAvatarFields({
          avatarPreset: 'preset-01',
          avatarObjectKey: null,
          organizationId,
          userId,
        }),
        avatarObjectKey: null,
      }
      members.set(id, member)
      const { avatarObjectKey: _ignored, ...dto } = member
      recordAudit({
        organizationId,
        actor,
        action: 'create',
        entityType: 'member',
        entityId: id,
        afterData: dto,
      })
      return dto
    },

    async updateMember(organizationId, memberId, input, actor) {
      const existing = members.get(memberId)
      if (!existing || existing.organizationId !== organizationId) return null
      const updated = {
        ...existing,
        fullName: input.fullName !== undefined ? input.fullName : existing.fullName,
        email: input.email !== undefined ? input.email.toLowerCase() : existing.email,
        role: input.role !== undefined ? input.role : existing.role,
      }
      members.set(memberId, updated)
      const user = users.get(existing.userId)
      if (user) {
        users.set(existing.userId, {
          ...user,
          fullName: updated.fullName,
          email: updated.email,
        })
      }
      const { avatarObjectKey: _ignored, ...dto } = updated
      recordAudit({
        organizationId,
        actor,
        action: 'update',
        entityType: 'member',
        entityId: memberId,
        beforeData: existing,
        afterData: dto,
      })
      return dto
    },

    async deleteMember(organizationId, memberId, actor): Promise<DeleteMemberResult> {
      const existing = members.get(memberId)
      if (!existing || existing.organizationId !== organizationId) {
        return { status: 'missing' }
      }
      members.delete(memberId)
      const canDeleteAuthAccount = ![...members.values()].some((m) => m.userId === existing.userId)
      recordAudit({
        organizationId,
        actor,
        action: 'delete',
        entityType: 'member',
        entityId: memberId,
        beforeData: existing,
      })
      return {
        status: 'deleted',
        userId: existing.userId,
        avatarObjectKey: existing.avatarObjectKey,
        canDeleteAuthAccount,
      }
    },

    async listAuditLogs(organizationId, query) {
      const limit = query.limit ?? 10
      const offset = query.offset ?? 0
      const fromTs = query.from ? jakartaDayStart(query.from).getTime() : null
      const toTs = query.to ? jakartaNextDayStart(query.to).getTime() : null
      const filtered = auditLogs.filter((entry) => {
        if (entry.organizationId !== organizationId) return false
        if (query.entityType && entry.entityType !== query.entityType) return false
        if (query.action && entry.action !== query.action) return false
        if (query.actorUserId && entry.actorUserId !== query.actorUserId) return false
        if (query.entityId && entry.entityId !== query.entityId) return false
        const ts = new Date(entry.createdAt).getTime()
        if (fromTs !== null && ts < fromTs) return false
        if (toTs !== null && ts >= toTs) return false
        return true
      })
      return {
        items: filtered.slice(offset, offset + limit),
        limit,
        offset,
        total: filtered.length,
      }
    },
  }
}
