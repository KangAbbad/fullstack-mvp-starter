import { afterEach, describe, expect, it, vi } from 'vitest'
import { isMissingLocalServiceBindingResponse, proxyToApi, resolveProxyApiOrigin } from './api'
import { fetchSsrBootstrap } from './ssr-data'

const originalEnv = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnv }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('proxyToApi thin same-origin cookie proxy', () => {
  it('forwards incoming Cookie, Origin, and X-Forwarded-* headers to apps/api and strips Host', async () => {
    const bindingFetch = vi.fn(async (req: RequestInfo | URL) => {
      const forwarded = req as Request
      return new Response(
        JSON.stringify({
          url: forwarded.url,
          cookie: forwarded.headers.get('cookie'),
          origin: forwarded.headers.get('origin'),
          host: forwarded.headers.get('host'),
          forwardedHost: forwarded.headers.get('x-forwarded-host'),
          forwardedProto: forwarded.headers.get('x-forwarded-proto'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const incoming = new Request('https://web.example.com/api/auth/session', {
      method: 'GET',
      headers: {
        cookie: '__Host-starter_app_access=acc-123; __Host-starter_app_refresh=ref-456',
        Origin: 'https://web.example.com',
        Host: 'web.example.com',
      },
    })

    const res = await proxyToApi({
      request: incoming,
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('pragma')).toBe('no-store')

    const body = (await res.json()) as {
      url: string
      cookie: string | null
      origin: string | null
      host: string | null
      forwardedHost: string | null
      forwardedProto: string | null
    }
    expect(body.url).toBe('https://starter-app-api.internal/auth/session')
    expect(body.cookie).toBe(
      '__Host-starter_app_access=acc-123; __Host-starter_app_refresh=ref-456',
    )
    expect(body.origin).toBe('https://web.example.com')
    expect(body.host).toBeNull()
    expect(body.forwardedHost).toBe('web.example.com')
    expect(body.forwardedProto).toBe('https')
  })

  it('copies all Set-Cookie values via getSetCookie() and sets Cache-Control: private, no-store', async () => {
    const bindingFetch = vi.fn(async () => {
      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
      })
      headers.append(
        'Set-Cookie',
        '__Host-starter_app_access=new-access; Path=/; HttpOnly; Secure; SameSite=Lax',
      )
      headers.append(
        'Set-Cookie',
        '__Host-starter_app_refresh=new-refresh; Path=/; HttpOnly; Secure; SameSite=Lax',
      )
      headers.append('Set-Cookie', 'starter_app_org=org-1; Path=/; SameSite=Lax')
      return new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers,
      })
    })

    const res = await proxyToApi({
      request: new Request('https://web.example.com/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'user@example.com', password: 'password123' }),
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('pragma')).toBe('no-store')
    expect(res.headers.getSetCookie()).toEqual([
      '__Host-starter_app_access=new-access; Path=/; HttpOnly; Secure; SameSite=Lax',
      '__Host-starter_app_refresh=new-refresh; Path=/; HttpOnly; Secure; SameSite=Lax',
      'starter_app_org=org-1; Path=/; SameSite=Lax',
    ])
    expect(await res.json()).toEqual({ authenticated: true })
  })

  it('sets Cache-Control: private, no-store on non-auth responses that carry Set-Cookie', async () => {
    const bindingFetch = vi.fn(async () => {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      headers.append('Set-Cookie', 'starter_app_access=refreshed; Path=/; HttpOnly; SameSite=Lax')
      headers.append('Set-Cookie', 'starter_app_refresh=rotated; Path=/; HttpOnly; SameSite=Lax')
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
    })

    const res = await proxyToApi({
      request: new Request('https://web.example.com/api/me', {
        method: 'GET',
        headers: { cookie: 'starter_app_access=old; starter_app_refresh=old-ref' },
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.getSetCookie()).toEqual([
      'starter_app_access=refreshed; Path=/; HttpOnly; SameSite=Lax',
      'starter_app_refresh=rotated; Path=/; HttpOnly; SameSite=Lax',
    ])
  })

  it('preserves redirect status, Location, and Set-Cookie on /api/auth/oauth/* without following', async () => {
    const bindingFetch = vi.fn(async () => {
      const headers = new Headers({
        Location: 'https://supabase.example.co/auth/v1/authorize?provider=google',
      })
      headers.append('Set-Cookie', '__Host-starter_app_pkce=pkce-val; Path=/; HttpOnly; Secure')
      return new Response(null, { status: 302, headers })
    })

    const res = await proxyToApi({
      request: new Request('https://web.example.com/api/auth/oauth/google/start', {
        method: 'GET',
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(
      'https://supabase.example.co/auth/v1/authorize?provider=google',
    )
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.getSetCookie()).toEqual([
      '__Host-starter_app_pkce=pkce-val; Path=/; HttpOnly; Secure',
    ])
  })

  it('preserves upstream headers for non-auth endpoints without Set-Cookie', async () => {
    const bindingFetch = vi.fn(async (req: RequestInfo | URL) => {
      const forwarded = req as Request
      return new Response(
        JSON.stringify({
          url: forwarded.url,
          cookie: forwarded.headers.get('cookie'),
          auth: forwarded.headers.get('authorization'),
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        },
      )
    })

    const incoming = new Request('https://web.example.com/api/me?check=1', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer test-jwt',
        cookie: 'starter_app_access=cookie-jwt',
      },
    })

    const res = await proxyToApi({
      request: incoming,
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await res.json()) as { url: string; cookie: string | null; auth: string | null }
    expect(body.url).toBe('https://starter-app-api.internal/me?check=1')
    expect(body.cookie).toBe('starter_app_access=cookie-jwt')
    expect(body.auth).toBe('Bearer test-jwt')
  })
})

describe('fetchSsrBootstrap', () => {
  it('returns { me: null } without calling upstream when incoming request has no Cookie header', async () => {
    const bindingFetch = vi.fn()
    const res = await fetchSsrBootstrap({
      request: new Request('https://web.example.com/dashboard', { method: 'GET' }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res).toEqual({ me: null })
    expect(bindingFetch).not.toHaveBeenCalled()
  })

  it('forwards Cookie to /me via Service Binding and returns MeResponseDTO', async () => {
    const mePayload = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'user@example.com',
        fullName: 'Test User',
        avatarPreset: 'preset-01',
        hasCustomAvatar: false,
        avatarUrl: null,
      },
      memberships: [],
      activeOrganizationId: null,
    }
    const bindingFetch = vi.fn(async (req: RequestInfo | URL) => {
      const forwarded = req as Request
      expect(forwarded.url).toBe('https://starter-app-api.internal/me')
      expect(forwarded.headers.get('cookie')).toBe('__Host-starter_app_access=acc-1')
      return Response.json(mePayload)
    })

    const res = await fetchSsrBootstrap({
      request: new Request('https://web.example.com/dashboard', {
        method: 'GET',
        headers: { cookie: '__Host-starter_app_access=acc-1' },
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(res).toEqual({ me: mePayload })
    expect(bindingFetch).toHaveBeenCalledTimes(1)
  })

  it('falls back to API_ORIGIN when no Service Binding is present', async () => {
    process.env.API_ORIGIN = 'http://127.0.0.1:4300/'
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const forwarded = input as Request
      expect(forwarded.url).toBe('http://127.0.0.1:4300/me')
      expect(forwarded.headers.get('cookie')).toBe('starter_app_access=local-acc')
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
    })
    vi.stubGlobal('fetch', fetchSpy)

    const res = await fetchSsrBootstrap({
      request: new Request('http://localhost:3760/dashboard', {
        method: 'GET',
        headers: { cookie: 'starter_app_access=local-acc' },
      }),
    })

    expect(res).toEqual({ me: null })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})

describe('proxy API_ORIGIN resolution', () => {
  it('prefers override then process.env.API_ORIGIN before localhost:3761 fallback', async () => {
    delete process.env.API_ORIGIN
    expect(await resolveProxyApiOrigin()).toBe('http://localhost:3761')

    process.env.API_ORIGIN = 'http://127.0.0.1:4100/'
    expect(await resolveProxyApiOrigin()).toBe('http://127.0.0.1:4100')

    expect(await resolveProxyApiOrigin('https://api-override.example/')).toBe(
      'https://api-override.example',
    )
  })

  it('forwards HTTP fallback requests to process.env.API_ORIGIN when no service binding is present', async () => {
    process.env.API_ORIGIN = 'http://127.0.0.1:4200/'
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      return Response.json({ target })
    })
    vi.stubGlobal('fetch', fetchSpy)

    const res = await proxyToApi({
      request: new Request('http://localhost:3760/api/health?verbose=1', { method: 'GET' }),
    })

    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(await res.json()).toEqual({ target: 'http://127.0.0.1:4200/health?verbose=1' })
  })

  it('detects Miniflare missing local Service Binding 503 text/plain responses only', () => {
    expect(
      isMissingLocalServiceBindingResponse(
        new Response(null, {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
        }),
        'Worker "starter-app-api" not found.\n',
      ),
    ).toBe(true)
    expect(
      isMissingLocalServiceBindingResponse(
        new Response(null, { status: 503, headers: { 'Content-Type': 'application/json' } }),
        'Worker "starter-app-api" not found.',
      ),
    ).toBe(false)
    expect(
      isMissingLocalServiceBindingResponse(
        new Response(null, { status: 503, headers: { 'Content-Type': 'text/plain' } }),
        'Service temporarily unavailable',
      ),
    ).toBe(false)
    expect(
      isMissingLocalServiceBindingResponse(
        new Response(null, { status: 502, headers: { 'Content-Type': 'text/plain' } }),
        'Worker "starter-app-api" not found.',
      ),
    ).toBe(false)
  })

  it('falls back to API_ORIGIN / localhost:3761 when Service Binding returns 503 Worker not found', async () => {
    delete process.env.API_ORIGIN
    const bindingFetch = vi.fn(
      async () =>
        new Response('Worker "starter-app-api" not found.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
        }),
    )
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const bodyText =
        init?.body instanceof ArrayBuffer ? new TextDecoder().decode(init.body) : undefined
      return Response.json({ target, method: init?.method, bodyText })
    })
    vi.stubGlobal('fetch', fetchSpy)

    const res = await proxyToApi({
      request: new Request('http://localhost:3760/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'sari@example.com', password: 'password12' }),
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(bindingFetch).toHaveBeenCalledTimes(1)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      target: 'http://localhost:3761/auth/login',
      method: 'POST',
      bodyText: JSON.stringify({ email: 'sari@example.com', password: 'password12' }),
    })
  })

  it('falls back in fetchSsrBootstrap when Service Binding returns 503 Worker not found', async () => {
    process.env.API_ORIGIN = 'http://127.0.0.1:4300/'
    const bindingFetch = vi.fn(
      async () =>
        new Response('Worker "starter-app-api" not found.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
    )
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      expect(target).toBe('http://127.0.0.1:4300/me')
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
    })
    vi.stubGlobal('fetch', fetchSpy)

    const res = await fetchSsrBootstrap({
      request: new Request('http://localhost:3760/dashboard', {
        method: 'GET',
        headers: { cookie: 'starter_app_access=local-acc' },
      }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })

    expect(bindingFetch).toHaveBeenCalledTimes(1)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(res).toEqual({ me: null })
  })

  it('passes through genuine JSON 503 and non-matching text/plain 503 without fallback', async () => {
    const configPayload = { code: 'config', error: 'Authentication is not fully configured.' }
    const bindingFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(configPayload), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('Database maintenance in progress', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
      )
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const jsonRes = await proxyToApi({
      request: new Request('http://localhost:3760/api/auth/login', { method: 'POST' }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })
    expect(jsonRes.status).toBe(503)
    expect(await jsonRes.json()).toEqual(configPayload)

    const textRes = await proxyToApi({
      request: new Request('http://localhost:3760/api/health', { method: 'GET' }),
      apiBindingOverride: { fetch: bindingFetch as typeof fetch },
    })
    expect(textRes.status).toBe(503)
    expect(await textRes.text()).toBe('Database maintenance in progress')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
