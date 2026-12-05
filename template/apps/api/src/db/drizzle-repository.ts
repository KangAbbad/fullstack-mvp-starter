import { findAuditLogList } from '../repositories/audit-logs/findAuditLogList'
import { createMember } from '../repositories/members/createMember'
import { deleteMember } from '../repositories/members/deleteMember'
import { findMemberList } from '../repositories/members/findMemberList'
import { updateMember } from '../repositories/members/updateMember'
import { bootstrapOrganization } from '../repositories/organizations/bootstrapOrganization'
import { findMemberAvatarByUser } from '../repositories/users/findMemberAvatarByUser'
import { findUserAvatarById } from '../repositories/users/findUserAvatarById'
import { updateUserAvatarObjectKey } from '../repositories/users/updateUserAvatarObjectKey'
import { updateUserProfile } from '../repositories/users/updateUserProfile'
import type { Database } from './client'
import type { RlsPrincipal } from './rls'
import type { AppRepository } from './types'

/**
 * Builds the Drizzle repository. `resolvePrincipal` returns the authenticated caller, whose
 * identity every user-scoped and organization-scoped query is evaluated under (`withRlsContext`).
 * Only organization bootstrap is privileged and takes an explicit `userId` instead.
 */
export function createDrizzleRepository(
  db: Database,
  resolvePrincipal: () => RlsPrincipal | null,
): AppRepository {
  const principalOf = (): RlsPrincipal => {
    const principal = resolvePrincipal()
    if (!principal) throw new Error('Authenticated principal required for repository access')
    return principal
  }

  return {
    createOrganization: async (userId, input, actor) => {
      const result = await bootstrapOrganization({ db, userId, input, actor })
      if (!result) throw new Error('Organization bootstrap returned no result')
      return result
    },
    getUserAvatar: async (userId) => findUserAvatarById({ db, principal: principalOf(), userId }),
    getOrganizationMemberAvatar: async (organizationId, userId) =>
      findMemberAvatarByUser({ db, principal: principalOf(), organizationId, userId }),
    updateUserProfile: async (userId, input, actor) =>
      updateUserProfile({ db, principal: principalOf(), userId, input, actor }),
    setUserAvatarObjectKey: async (userId, objectKey, actor) =>
      updateUserAvatarObjectKey({ db, principal: principalOf(), userId, objectKey, actor }),
    listMembers: async (organizationId) =>
      findMemberList({ db, principal: principalOf(), organizationId }),
    createMember: async (organizationId, input, actor) =>
      createMember({ db, principal: principalOf(), organizationId, input, actor }),
    updateMember: async (organizationId, memberId, input, actor) =>
      updateMember({ db, principal: principalOf(), organizationId, memberId, input, actor }),
    deleteMember: async (organizationId, memberId, actor) =>
      deleteMember({ db, principal: principalOf(), organizationId, memberId, actor }),
    listAuditLogs: async (organizationId, query) =>
      findAuditLogList({ db, principal: principalOf(), organizationId, query }),
  }
}
