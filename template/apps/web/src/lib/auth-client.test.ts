import { afterEach, describe, expect, it, vi } from 'vitest'
import { sessionStore } from '@/stores/session'
import {
  applyPublicSession,
  fetchOauthGoogleEnabled,
  requestPasswordReset,
  restoreSession,
  signIn,
  signOut,
  signUp,
} from './auth-client'
import { authFlowCopy, LoginError } from './login'

const meBody = {
  user: {
    id: '10000000-0000-4000-8000-000000000002',
    email: 'sari@example.com',
    fullName: 'Sari',
    avatarPreset: 'preset-01' as const,
    hasCustomAvatar: false,
    avatarUrl: '/avatars/preset-01.webp',
  },
  memberships: [
    {
      organizationId: '10000000-0000-4000-8000-000000000001',
      organizationName: 'Org',
      role: 'owner' as const,
    },
  ],
  activeOrganizationId: '10000000-0000-4000-8000-000000000001',
}

afterEach(() => {
  sessionStore.current.set(null)
  vi.restoreAllMocks()
})

describe('auth-client BFF transport', () => {
  it('signIn posts to /api/auth/login with credentials and stores metadata only', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            email: 'sari@example.com',
            expiresAt: exp,
            organizationId: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(meBody), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )

    const result = await signIn('sari@example.com', 'password12')

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ email: 'sari@example.com', password: 'password12' }),
      }),
    )
    expect(result.session).toEqual({
      email: 'sari@example.com',
      expiresAt: exp,
      organizationId: meBody.activeOrganizationId,
    })
    expect(result.session).not.toHaveProperty('accessToken')
    expect(sessionStore.current.peek()).toEqual(result.session)
  })

  it('signIn maps 401 to credentials LoginError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Invalid email or password' }), { status: 401 }),
    )

    await expect(signIn('sari@example.com', 'badpass12')).rejects.toMatchObject({
      name: 'LoginError',
      kind: 'credentials',
    } satisfies Partial<LoginError>)
  })

  it('restoreSession reads /api/auth/session and refreshes when near expiry', async () => {
    const exp = Math.floor(Date.now() / 1000) + 30
    const refreshedExp = Math.floor(Date.now() / 1000) + 3600
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            email: 'sari@example.com',
            expiresAt: exp,
            organizationId: null,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            email: 'sari@example.com',
            expiresAt: refreshedExp,
            organizationId: null,
          }),
          { status: 200 },
        ),
      )

    const restored = await restoreSession()
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/session')
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/auth/refresh')
    expect(restored.session?.expiresAt).toBe(refreshedExp)
    expect(restored.expired).toBe(false)
  })

  it('signUp and requestPasswordReset hit BFF endpoints', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: false,
            requiresConfirmation: true,
            email: 'sari@example.com',
            expiresAt: null,
            organizationId: null,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    await expect(signUp('sari@example.com', 'password12')).resolves.toEqual({
      requiresConfirmation: true,
    })
    await requestPasswordReset('sari@example.com')

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/signup')
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/auth/forgot-password')
  })

  it('signOut posts logout and clears metadata', async () => {
    sessionStore.current.set({
      email: 'sari@example.com',
      expiresAt: 1_900_000_000,
      organizationId: null,
    })
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }))

    await signOut()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    )
    expect(sessionStore.current.peek()).toBeNull()
  })

  it('applyPublicSession rejects expired metadata', () => {
    expect(
      applyPublicSession({
        authenticated: true,
        email: 'sari@example.com',
        expiresAt: Math.floor(Date.now() / 1000) - 10,
        organizationId: null,
      }),
    ).toBeNull()
    expect(sessionStore.current.peek()).toBeNull()
  })
})

describe('auth-client rate limit, context, and oauth flag', () => {
  it('signIn maps 429 to rateLimit', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 429 }))
    await expect(signIn('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'rateLimit',
    })
  })

  it('signUp maps 400 to validation and 429 to rateLimit', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 400 }))
      .mockResolvedValueOnce(new Response('{}', { status: 429 }))
    await expect(signUp('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'validation',
    })
    await expect(signUp('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'rateLimit',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('signIn keeps 400 as credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }))
    await expect(signIn('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'credentials',
    })
  })

  it('requestPasswordReset throws rateLimit on 429', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 429 }))
    await expect(requestPasswordReset('sari@example.com')).rejects.toMatchObject({
      kind: 'rateLimit',
    })
  })

  it('fetchOauthGoogleEnabled is true only when the session reports it', async () => {
    const base = { authenticated: false, email: null, expiresAt: null, organizationId: null }
    const spy = vi.spyOn(globalThis, 'fetch')
    spy.mockResolvedValueOnce(new Response(JSON.stringify(base), { status: 200 }))
    expect(await fetchOauthGoogleEnabled()).toBe(false)
    spy.mockResolvedValueOnce(
      new Response(JSON.stringify({ ...base, oauthGoogleEnabled: true }), { status: 200 }),
    )
    expect(await fetchOauthGoogleEnabled()).toBe(true)
    spy.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    expect(await fetchOauthGoogleEnabled()).toBe(false)
  })
})

describe('auth-client 503 classification and non-login error copy', () => {
  it('maps non-JSON and non-config 503 responses to network across signIn, signUp, and requestPasswordReset', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('Service Unavailable', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'database_unavailable', error: 'Database down' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('Worker "starter-app-api" not found.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
      )

    await expect(signIn('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'network',
    })
    await expect(signUp('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'network',
    })
    await expect(requestPasswordReset('sari@example.com')).rejects.toMatchObject({
      kind: 'network',
    })
  })

  it('maps JSON 503 with code=config or configuration message to config', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: 'config', error: 'Konfigurasi autentikasi belum lengkap.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Authentication is not configured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: 'config', error: 'Authentication is not configured' }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )

    await expect(signIn('sari@example.com', 'password12')).rejects.toMatchObject({ kind: 'config' })
    await expect(signUp('sari@example.com', 'password12')).rejects.toMatchObject({ kind: 'config' })
    await expect(requestPasswordReset('sari@example.com')).rejects.toMatchObject({ kind: 'config' })
  })

  it('uses signup-specific error message instead of login copy when signUp fails unexpectedly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Unexpected failure' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(signUp('sari@example.com', 'password12')).rejects.toMatchObject({
      kind: 'unknown',
      message: authFlowCopy.signupFailed,
    } satisfies Partial<LoginError>)
  })
})
