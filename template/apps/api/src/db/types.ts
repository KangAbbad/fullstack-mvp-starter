import {
  avatarPresetPath,
  AvatarPresetDTOSchema,
  type AvatarPresetIdDTO,
  type MembershipDTO,
} from '@starter/shared/auth'
import type {
  AuditLogDTO,
  AuditLogListParamsDTO,
  CreateMemberRequestBodyDTO,
  CreateOrganizationInput,
  MemberDTO,
  UpdateMemberRequestBodyDTO,
} from '@starter/shared/contracts'

export type Page<T> = {
  items: T[]
  limit: number
  offset: number
  total: number
}

export type DeleteResult = 'deleted' | 'missing' | 'conflict'

export type DeleteMemberResult =
  | { status: 'missing' }
  | {
      status: 'deleted'
      userId: string
      avatarObjectKey: string | null
      canDeleteAuthAccount: boolean
    }

export type OrganizationBootstrapResult = {
  membership: MembershipDTO
  activeOrganizationId: string
}

export type UserAvatarRecord = {
  userId: string
  email: string
  fullName: string | null
  avatarPreset: AvatarPresetIdDTO
  avatarObjectKey: string | null
}

export type UpdateUserProfileInput = {
  fullName?: string
  email?: string
  avatarPreset?: AvatarPresetIdDTO
  clearCustomAvatar?: boolean
}

export type AuditActor = {
  userId: string | null
  email?: string | null | undefined
  fullName?: string | null | undefined
}

export type UserAvatarUpdateResult = {
  user: UserAvatarRecord
  previousAvatarObjectKey: string | null
}

const REDACTED_AUDIT_KEYS = new Set([
  'password',
  'encryptedPassword',
  'encrypted_password',
  'passwordHash',
  'password_hash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
])

function sanitizeAuditValue(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map((entry) => sanitizeAuditValue(entry))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (REDACTED_AUDIT_KEYS.has(key) || entry === undefined) continue
      out[key] = sanitizeAuditValue(entry)
    }
    return out
  }
  return value
}

export function sanitizeAuditRecord(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!record) return null
  return sanitizeAuditValue(record) as Record<string, unknown>
}

export function jakartaDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000+07:00`)
}

export function jakartaNextDayStart(isoDate: string): Date {
  return new Date(jakartaDayStart(isoDate).getTime() + 86_400_000)
}

export function memberSnapshot(member: {
  id: string
  organizationId: string
  userId: string
  email: string
  fullName: string | null
  role: string
}): Record<string, unknown> {
  return {
    id: member.id,
    organizationId: member.organizationId,
    userId: member.userId,
    email: member.email,
    fullName: member.fullName,
    role: member.role,
  }
}

export function userProfileSnapshot(user: UserAvatarRecord): Record<string, unknown> {
  return {
    userId: user.userId,
    email: user.email,
    fullName: user.fullName,
    avatarPreset: user.avatarPreset,
    avatarObjectKey: user.avatarObjectKey,
  }
}

export function normalizeAvatarPreset(raw: string | null | undefined): AvatarPresetIdDTO {
  const parsed = AvatarPresetDTOSchema.safeParse(raw)
  return parsed.success ? parsed.data : 'preset-01'
}

export function buildAvatarFields(input: {
  avatarPreset: string | null | undefined
  avatarObjectKey: string | null | undefined
  organizationId?: string
  userId?: string
}): {
  avatarPreset: AvatarPresetIdDTO
  hasCustomAvatar: boolean
  avatarUrl: string
} {
  const avatarPreset = normalizeAvatarPreset(input.avatarPreset)
  const key =
    input.avatarObjectKey && input.avatarObjectKey.trim().length > 0 ? input.avatarObjectKey : null
  const hasCustomAvatar = Boolean(key)
  const avatarUrl = key
    ? input.organizationId && input.userId
      ? `/organizations/${input.organizationId}/members/${input.userId}/avatar?v=${encodeURIComponent(key)}`
      : `/me/avatar?v=${encodeURIComponent(key)}`
    : avatarPresetPath(avatarPreset)

  return {
    avatarPreset,
    hasCustomAvatar,
    avatarUrl,
  }
}

export type AppRepository = {
  /** Creates an organization with the user as `owner`. Privileged organization bootstrap. */
  createOrganization(
    userId: string,
    input: CreateOrganizationInput,
    actor?: AuditActor,
  ): Promise<OrganizationBootstrapResult>

  getUserAvatar(userId: string): Promise<UserAvatarRecord | null>
  getOrganizationMemberAvatar(
    organizationId: string,
    userId: string,
  ): Promise<UserAvatarRecord | null>
  updateUserProfile(
    userId: string,
    input: UpdateUserProfileInput,
    actor?: AuditActor,
  ): Promise<UserAvatarUpdateResult | null>
  setUserAvatarObjectKey(
    userId: string,
    objectKey: string | null,
    actor?: AuditActor,
  ): Promise<UserAvatarUpdateResult | null>

  listMembers(organizationId: string): Promise<MemberDTO[]>
  createMember(
    organizationId: string,
    input: CreateMemberRequestBodyDTO,
    actor?: AuditActor,
  ): Promise<MemberDTO>
  updateMember(
    organizationId: string,
    memberId: string,
    input: UpdateMemberRequestBodyDTO,
    actor?: AuditActor,
  ): Promise<MemberDTO | null>
  deleteMember(
    organizationId: string,
    memberId: string,
    actor?: AuditActor,
  ): Promise<DeleteMemberResult>

  listAuditLogs(organizationId: string, query: AuditLogListParamsDTO): Promise<Page<AuditLogDTO>>
}
