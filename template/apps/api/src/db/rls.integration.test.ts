import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDatabasePrincipalLookup } from '../auth/jwt'
import { createDatabase, type DatabaseInstance } from './client'
import { createDrizzleRepository } from './drizzle-repository'
import { withRlsContext } from './rls'
import { organizations, users } from './schema'

const rlsDatabaseUrl = process.env.RLS_TEST_DATABASE_URL?.trim()
const describeRls = rlsDatabaseUrl ? describe : describe.skip

const baselineSqlPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../drizzle/0000_baseline.sql',
)

const authStubSql = `
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb
);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid;
$$;
`

async function seedAuthUser(
  instance: DatabaseInstance,
  input: { id: string; email: string; fullName?: string },
) {
  await instance.db.execute(sql`
    INSERT INTO auth.users (id, email, raw_user_meta_data)
    VALUES (
      ${input.id}::uuid,
      ${input.email},
      jsonb_build_object('full_name', ${input.fullName ?? 'User'}::text)
    )
    ON CONFLICT (id) DO NOTHING
  `)
  await instance.db
    .insert(users)
    .values({
      id: input.id,
      email: input.email,
      fullName: input.fullName ?? 'User',
    })
    .onConflictDoNothing()
}

describeRls('PostgreSQL runtime RLS integration', () => {
  let instance: DatabaseInstance

  beforeAll(async () => {
    instance = createDatabase(rlsDatabaseUrl!, { max: 2, idleTimeout: 5 })
    await instance.client.unsafe(authStubSql)
    const baselineSql = readFileSync(baselineSqlPath, 'utf8')
    await instance.client.unsafe(baselineSql)

    // Verify organizations has no finance-domain currency columns
    const columns = await instance.db.execute(sql`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'organizations'
    `)
    const columnNames = columns.map((row) => String((row as { column_name: string }).column_name))
    expect(columnNames).not.toContain('currency')
    expect(columnNames).not.toContain('currency_scale')
  })

  afterAll(async () => {
    await instance?.client.end({ timeout: 2 })
  })

  it('enforces cross-tenant isolation under withRlsContext and prevents recursive RLS loops', async () => {
    const ownerA = randomUUID()
    const ownerB = randomUUID()
    const sharedUser = randomUUID()

    await seedAuthUser(instance, {
      id: ownerA,
      email: `owner-a-${ownerA}@example.com`,
      fullName: 'Owner A',
    })
    await seedAuthUser(instance, {
      id: ownerB,
      email: `owner-b-${ownerB}@example.com`,
      fullName: 'Owner B',
    })

    const repoA = createDrizzleRepository(instance.db, () => ({ userId: ownerA }))
    const repoB = createDrizzleRepository(instance.db, () => ({ userId: ownerB }))

    // Newly registered user starts with zero memberships until explicit onboarding
    const initialPrincipalA = await createDatabasePrincipalLookup(instance.db, {
      bypassCache: true,
    })({ userId: ownerA })
    expect(initialPrincipalA?.memberships).toEqual([])
    expect(initialPrincipalA?.activeOrganizationId).toBeNull()

    const orgA = await repoA.createOrganization(ownerA, { name: 'Workspace A' }, { userId: ownerA })
    expect(orgA.membership.role).toBe('owner')

    const orgB = await repoB.createOrganization(ownerB, { name: 'Workspace B' }, { userId: ownerB })
    const orgAId = orgA.membership.organizationId
    const orgBId = orgB.membership.organizationId

    // Owner A cannot see Org B or its members via withRlsContext
    const orgsSeenByA = await withRlsContext(instance.db, { userId: ownerA }, (tx) =>
      tx.select({ id: organizations.id }).from(organizations),
    )
    expect(orgsSeenByA.map((row) => row.id)).toEqual([orgAId])

    const orgBMemberListAsA = await repoA.listMembers(orgBId)
    expect(orgBMemberListAsA).toEqual([])

    const orgBLogsAsA = await repoA.listAuditLogs(orgBId, { limit: 10, offset: 0 })
    expect(orgBLogsAsA.items).toEqual([])

    // Owner A cannot read Owner B's user record under RLS
    const ownerBAvatarAsA = await repoA.getUserAvatar(ownerB)
    expect(ownerBAvatarAsA).toBeNull()

    // Owner A creates a member in Org A; principal lookup works under RLS without recursion
    const createdMember = await repoA.createMember(
      orgAId,
      {
        email: `shared-${sharedUser}@example.com`,
        fullName: 'Shared Member',
        password: 'Password123!',
        role: 'viewer',
      },
      { userId: ownerA },
    )
    expect(createdMember.role).toBe('viewer')

    const orgAMembersAsA = await repoA.listMembers(orgAId)
    expect(orgAMembersAsA.map((m) => m.id)).toContain(createdMember.id)

    // Lookup principal for Owner A and newly created member runs cleanly under withRlsContext
    const ownerAPrincipal = await createDatabasePrincipalLookup(instance.db, { bypassCache: true })(
      { userId: ownerA },
    )
    expect(ownerAPrincipal?.memberships.map((m) => m.organizationId)).toEqual([orgAId])

    const memberPrincipal = await createDatabasePrincipalLookup(instance.db, { bypassCache: true })(
      { userId: createdMember.userId },
    )
    expect(memberPrincipal?.memberships.map((m) => m.organizationId)).toEqual([orgAId])

    // Viewer cannot delete or insert memberships directly under RLS
    await expect(
      withRlsContext(instance.db, { userId: createdMember.userId }, (tx) =>
        tx.execute(sql`
          DELETE FROM public.memberships WHERE id = ${createdMember.id}::uuid
        `),
      ),
    ).resolves.toBeDefined()

    // Because viewer does not have owner role, DELETE affected 0 rows and membership still exists
    const stillThere = await repoA.listMembers(orgAId)
    expect(stillThere.some((m) => m.id === createdMember.id)).toBe(true)

    // Owner A deleting a member who has no other memberships sets canDeleteAuthAccount === true
    const deleteResult = await repoA.deleteMember(orgAId, createdMember.id, { userId: ownerA })
    expect(deleteResult).toMatchObject({
      status: 'deleted',
      userId: createdMember.userId,
      canDeleteAuthAccount: true,
    })

    // Cross-org member deletion: user in Org A + Org B preserves auth account when removed from Org A
    await seedAuthUser(instance, {
      id: sharedUser,
      email: `multi-${sharedUser}@example.com`,
      fullName: 'Multi Org',
    })
    const multiRepo = createDrizzleRepository(instance.db, () => ({ userId: sharedUser }))
    const multiOrg1 = await multiRepo.createOrganization(
      sharedUser,
      { name: 'Multi 1' },
      { userId: sharedUser },
    )
    const multiOrg2 = await multiRepo.createOrganization(
      sharedUser,
      { name: 'Multi 2' },
      { userId: sharedUser },
    )
    const memberInOrg1 = (await multiRepo.listMembers(multiOrg1.membership.organizationId))[0]!
    const secondOwner = randomUUID()
    await seedAuthUser(instance, {
      id: secondOwner,
      email: `second-${secondOwner}@example.com`,
      fullName: 'Second Owner',
    })
    // Add a second owner to Multi 1 so sharedUser can be deleted from Multi 1
    await instance.db.execute(sql`
      INSERT INTO public.memberships (organization_id, user_id, role)
      VALUES (${multiOrg1.membership.organizationId}::uuid, ${secondOwner}::uuid, 'owner')
    `)

    const partialDelete = await multiRepo.deleteMember(
      multiOrg1.membership.organizationId,
      memberInOrg1.id,
      { userId: sharedUser },
    )
    expect(partialDelete).toMatchObject({
      status: 'deleted',
      userId: sharedUser,
      canDeleteAuthAccount: false,
    })

    // Shared user still has membership in Multi 2
    const remainingPrincipal = await createDatabasePrincipalLookup(instance.db, {
      bypassCache: true,
    })({ userId: sharedUser })
    expect(remainingPrincipal?.memberships.map((m) => m.organizationId)).toEqual([
      multiOrg2.membership.organizationId,
    ])
  })
})
