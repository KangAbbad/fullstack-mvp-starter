import { PublicAuthSessionSchema, type PublicAuthSession } from '@starter/shared/auth'
import { z } from 'zod/v4-mini'
import {
  authFailureMessage,
  authUi,
  classifyLoginError,
  classifyThrown,
  isAuthConfigSignal,
  isRateLimitSignal,
  LoginError,
  type LoginFailureKind,
} from './login'
import { fetchMe } from './me'
import {
  clearClientSession,
  isSessionExpired,
  isSessionNearExpiry,
  writeClientSession,
  type ClientSession,
} from './session'

let logoutUntil = 0

export function markLogout(now = Date.now()) {
  logoutUntil = now + 2000
}

export function isLogoutInProgress(now = Date.now()) {
  return now < logoutUntil
}

function toClientSession(data: PublicAuthSession): ClientSession {
  return {
    email: (data.email ?? '').trim().toLowerCase(),
    expiresAt: data.expiresAt,
    organizationId: data.organizationId,
  }
}

async function parseAuthJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

export type AuthErrorContext = 'login' | 'signup' | 'reset'

function authErrorKind(
  response: Response,
  payload: unknown,
  context: AuthErrorContext = 'login',
): LoginFailureKind {
  let message: string | undefined
  let code: string | undefined
  if (payload && typeof payload === 'object') {
    const { error, code: rawCode } = payload as { error?: unknown; code?: unknown }
    if (typeof error === 'string') message = error
    if (typeof rawCode === 'string') code = rawCode
  }
  if (isRateLimitSignal({ message, code, status: response.status })) return 'rateLimit'
  if (response.status === 503) {
    return isAuthConfigSignal({ message, code }) ? 'config' : 'network'
  }
  if (response.status === 401) return context === 'login' ? 'credentials' : 'unknown'
  if (response.status === 400) return context === 'login' ? 'credentials' : 'validation'
  if (response.status === 0) return 'network'
  return classifyLoginError({ message, code, status: response.status })
}

async function authFetch(path: string, init?: RequestInit): Promise<Response> {
  const hasJsonBody = Boolean(init?.body) && !(init?.body instanceof FormData)
  return fetch(path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
}

export async function fetchAuthSession(): Promise<PublicAuthSession | null> {
  try {
    const response = await authFetch('/api/auth/session', { method: 'GET' })
    if (!response.ok) return null
    const parsed = PublicAuthSessionSchema.safeParse(await parseAuthJson(response))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Whether the server enables Google OAuth (hidden by default / on failure). */
export async function fetchOauthGoogleEnabled(): Promise<boolean> {
  const session = await fetchAuthSession()
  return session?.oauthGoogleEnabled === true
}

export async function refreshAuthSession(): Promise<PublicAuthSession | null> {
  try {
    const response = await authFetch('/api/auth/refresh', { method: 'POST' })
    if (!response.ok) return null
    const parsed = PublicAuthSessionSchema.safeParse(await parseAuthJson(response))
    return parsed.success && parsed.data.authenticated ? parsed.data : null
  } catch {
    return null
  }
}

function authRedirectUrl(path: string) {
  if (typeof window === 'undefined') return undefined
  return `${window.location.origin}${path}`
}

export async function restoreSession(now = Date.now()) {
  try {
    let publicSession = await fetchAuthSession()
    if (!publicSession?.authenticated) {
      clearClientSession()
      return { session: null, expired: false }
    }

    let client = toClientSession(publicSession)
    if (isSessionExpired(client, now) || isSessionNearExpiry(client, now)) {
      const refreshed = await refreshAuthSession()
      if (!refreshed?.authenticated) {
        clearClientSession()
        markLogout(now)
        return { session: null, expired: true }
      }
      client = toClientSession(refreshed)
    }

    if (isSessionExpired(client, now)) {
      clearClientSession()
      markLogout(now)
      return { session: null, expired: true }
    }

    writeClientSession(client)
    return { session: client, expired: false }
  } catch (error) {
    if (classifyThrown(error) === 'network') return { session: null, expired: false }
    return { session: null, expired: false }
  }
}

export async function signIn(email: string, password: string) {
  const normalized = email.trim().toLowerCase()

  let response: Response
  try {
    response = await authFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: normalized, password }),
    })
  } catch (error) {
    throw new LoginError(classifyThrown(error))
  }

  const payload = await parseAuthJson(response)
  if (!response.ok) {
    throw new LoginError(authErrorKind(response, payload, 'login'))
  }

  const parsed = PublicAuthSessionSchema.safeParse(payload)
  if (!parsed.success || !parsed.data.authenticated) {
    throw new LoginError('unknown')
  }

  const session = toClientSession(parsed.data)
  writeClientSession(session)

  try {
    const me = await fetchMe()
    const nextSession: ClientSession = {
      ...session,
      organizationId: me.activeOrganizationId ?? session.organizationId,
    }
    writeClientSession(nextSession)
    return { session: nextSession, me }
  } catch (error) {
    clearClientSession()
    markLogout()
    try {
      await authFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // Ignore logout failures during rollback
    }
    throw error
  }
}

export async function signOut(options?: { keepProfile?: boolean }) {
  markLogout()
  clearClientSession(options)
  try {
    await authFetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // Ignore network errors during logout cleanup
  }
}

export function applyPublicSession(data: {
  authenticated: boolean
  email: string | null
  expiresAt: number | null
  organizationId: string | null
}): ClientSession | null {
  if (!data.authenticated) {
    clearClientSession()
    return null
  }
  const next = toClientSession(data)
  if (isSessionExpired(next, Date.now())) {
    clearClientSession()
    return null
  }
  writeClientSession(next)
  return next
}

export async function updateAuthEmail(email: string): Promise<{ requiresConfirmation: boolean }> {
  const normalized = email.trim().toLowerCase()

  let response: Response
  try {
    response = await authFetch('/api/auth/user', {
      method: 'PATCH',
      body: JSON.stringify({ email: normalized }),
    })
  } catch (error) {
    throw new Error(classifyThrown(error) === 'network' ? authUi.network : authUi.updateEmailFailed)
  }

  const payload = await parseAuthJson(response)
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : authUi.updateEmailFailed
    throw new Error(message)
  }

  const parsed = z
    .object({
      ok: z.optional(z.boolean()),
      email: z.optional(z.nullable(z.string())),
      requiresConfirmation: z.optional(z.boolean()),
    })
    .safeParse(payload)

  return { requiresConfirmation: Boolean(parsed.success && parsed.data.requiresConfirmation) }
}

export async function updateAuthPassword(password: string): Promise<void> {
  let response: Response
  try {
    response = await authFetch('/api/auth/user', {
      method: 'PATCH',
      body: JSON.stringify({ password }),
    })
  } catch (error) {
    throw new Error(
      classifyThrown(error) === 'network' ? authUi.network : authUi.updatePasswordFailed,
    )
  }

  if (!response.ok) {
    const payload = await parseAuthJson(response)
    const message =
      payload &&
      typeof payload === 'object' &&
      typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : authUi.updatePasswordFailed
    throw new Error(message)
  }
}

/**
 * Registers a new account. Returns `requiresConfirmation: true` when email
 * confirmation is required before a session is issued.
 */
export async function signUp(
  email: string,
  password: string,
): Promise<{ requiresConfirmation: boolean }> {
  const normalized = email.trim().toLowerCase()
  try {
    const redirectTo = authRedirectUrl('/login')
    const response = await authFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: normalized,
        password,
        ...(redirectTo ? { redirectTo: '/login' } : {}),
      }),
    })
    const payload = await parseAuthJson(response)
    if (!response.ok) {
      const kind = authErrorKind(response, payload, 'signup')
      throw new LoginError(kind, authFailureMessage(kind, 'signup'))
    }

    const parsed = PublicAuthSessionSchema.safeParse(payload)
    if (!parsed.success) {
      throw new LoginError('unknown', authFailureMessage('unknown', 'signup'))
    }

    if (parsed.data.authenticated) {
      applyPublicSession(parsed.data)
      return { requiresConfirmation: false }
    }
    return { requiresConfirmation: parsed.data.requiresConfirmation ?? true }
  } catch (error) {
    if (error instanceof LoginError) throw error
    const kind = classifyThrown(error)
    throw new LoginError(kind, authFailureMessage(kind, 'signup'))
  }
}

/**
 * Sends a password reset email. Never reveals whether the email is registered:
 * only config/rate-limit/network failures are surfaced.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase()
  try {
    const response = await authFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({
        email: normalized,
        redirectTo: '/reset-password',
      }),
    })
    if (response.status === 429) {
      throw new LoginError('rateLimit', authFailureMessage('rateLimit', 'forgot'))
    }
    if (response.status === 503) {
      const payload = await parseAuthJson(response)
      const kind = authErrorKind(response, payload, 'reset')
      throw new LoginError(kind, authFailureMessage(kind, 'forgot'))
    }
    if (!response.ok && response.status !== 400) {
      if (response.status === 0 || response.status >= 500) {
        throw new LoginError('network', authFailureMessage('network', 'forgot'))
      }
    }
  } catch (error) {
    if (error instanceof LoginError) throw error
    const kind = classifyThrown(error)
    if (kind === 'network') {
      throw new LoginError('network', authFailureMessage('network', 'forgot'))
    }
  }
}

/** Sets a new password for the user in the current (recovery) session. */
export async function updatePassword(password: string): Promise<void> {
  try {
    const response = await authFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
    const payload = await parseAuthJson(response)
    if (!response.ok) {
      const kind = authErrorKind(response, payload, 'reset')
      throw new LoginError(kind, authFailureMessage(kind, 'reset'))
    }
  } catch (error) {
    if (error instanceof LoginError) throw error
    const kind = classifyThrown(error)
    throw new LoginError(kind, authFailureMessage(kind, 'reset'))
  }
}
