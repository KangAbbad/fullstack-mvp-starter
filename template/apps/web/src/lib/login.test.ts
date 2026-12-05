import { describe, expect, it } from 'vitest'
import {
  authFailureMessage,
  authUiCatalog,
  classifyLoginError,
  classifyThrown,
  loginCallbackErrorMessage,
  parseLoginCallbackError,
  loginCopy,
  loginFailureMessage,
  loginFieldErrors,
  loginSchema,
  LoginError,
  authFieldErrors,
  authFlowCopy,
  forgotPasswordSchema,
  resetPasswordSchema,
  signupSchema,
} from './login'

describe('loginSchema', () => {
  it('requires a valid email and password of at least 8 characters', () => {
    expect(
      loginSchema.safeParse({ email: 'sari@example.com', password: 'password12' }).success,
    ).toBe(true)

    const invalid = loginSchema.safeParse({ email: 'not-an-email', password: 'short' })
    expect(invalid.success).toBe(false)
    if (!invalid.success) {
      expect(loginFieldErrors(invalid.error)).toEqual({
        email: 'Masukkan email yang valid',
        password: 'Kata sandi minimal 8 karakter',
      })
    }
  })
})

describe('login messages and classification', () => {
  it('uses expected copy for credentials, network, and expiration', () => {
    expect(loginFailureMessage('credentials')).toBe(loginCopy.credentials)
    expect(loginCopy.credentials).toBe('Email atau kata sandi tidak cocok.')
    expect(loginCopy.network).toBe('Tidak bisa menghubungi server. Coba lagi.')
    expect(loginCopy.expired).toBe('Sesi Anda sudah berakhir. Masuk kembali.')
  })

  it('recognizes BFF auth errors for credentials, config, and network', () => {
    expect(classifyLoginError({ message: 'Invalid email or password', status: 401 })).toBe(
      'credentials',
    )
    expect(classifyLoginError({ message: 'Authentication is not configured', status: 503 })).toBe(
      'config',
    )
    expect(classifyLoginError({ code: 'config', status: 503 })).toBe('config')
    expect(classifyLoginError({ status: 503 })).toBe('network')
    expect(classifyLoginError({ code: 'database_unavailable', status: 503 })).toBe('network')
    expect(classifyLoginError({ message: 'Failed to fetch', status: 0 })).toBe('network')
    expect(classifyLoginError({ message: 'Email not confirmed', status: 400 })).toBe('unknown')
    expect(classifyThrown(new TypeError('Failed to fetch'))).toBe('network')
    expect(classifyThrown(new LoginError('config'))).toBe('config')
  })
})

describe('rate limit and validation kinds', () => {
  it('maps 429 and Supabase rate-limit codes to rateLimit', () => {
    expect(classifyLoginError({ status: 429 })).toBe('rateLimit')
    for (const code of ['over_email_send_rate_limit', 'over_request_rate_limit', 'rate_limited']) {
      expect(classifyLoginError({ code, status: 400 })).toBe('rateLimit')
      expect(classifyLoginError({ message: code })).toBe('rateLimit')
    }
    expect(loginFailureMessage('rateLimit')).toBe(
      'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.',
    )
    expect(loginFailureMessage('validation')).toBe('Data yang dikirim tidak valid.')
    expect(new LoginError('rateLimit').message).toBe(loginCopy.rateLimit)
    expect(classifyThrown(new LoginError('validation'))).toBe('validation')
  })

  it('parses callback errors and renders localized copy', () => {
    expect(parseLoginCallbackError('rate_limited')).toBe('rate_limited')
    expect(parseLoginCallbackError('otp_expired')).toBe('otp_expired')
    expect(parseLoginCallbackError('nope')).toBeUndefined()
    expect(loginCallbackErrorMessage('rate_limited')).toBe(loginCopy.rateLimit)
    expect(loginCallbackErrorMessage('pkce_missing')).toContain('Sesi masuk')
  })
})

describe('auth flow schemas', () => {
  it('validates signup with matching passwords', () => {
    expect(
      signupSchema.safeParse({
        email: 'sari@example.com',
        password: 'password12',
        confirmPassword: 'password12',
      }).success,
    ).toBe(true)

    const invalid = signupSchema.safeParse({
      email: 'bad',
      password: 'short',
      confirmPassword: 'other',
    })
    expect(invalid.success).toBe(false)
    if (!invalid.success) {
      const errors = authFieldErrors(invalid.error)
      expect(errors.email).toBe('Masukkan email yang valid')
      expect(errors.password).toBe('Kata sandi minimal 8 karakter')
    }

    const mismatch = signupSchema.safeParse({
      email: 'sari@example.com',
      password: 'password12',
      confirmPassword: 'password13',
    })
    expect(mismatch.success).toBe(false)
    if (!mismatch.success) {
      expect(authFieldErrors(mismatch.error)).toEqual({
        confirmPassword: 'Konfirmasi kata sandi tidak cocok',
      })
    }
  })

  it('validates forgot password email', () => {
    expect(forgotPasswordSchema.safeParse({ email: ' sari@example.com ' }).success).toBe(true)
    const invalid = forgotPasswordSchema.safeParse({ email: 'nope' })
    expect(invalid.success).toBe(false)
    if (!invalid.success) {
      expect(authFieldErrors(invalid.error)).toEqual({ email: 'Masukkan email yang valid' })
    }
  })

  it('validates reset password', () => {
    expect(
      resetPasswordSchema.safeParse({ password: 'password12', confirmPassword: 'password12' })
        .success,
    ).toBe(true)
    const invalid = resetPasswordSchema.safeParse({ password: 'password12', confirmPassword: 'x' })
    expect(invalid.success).toBe(false)
    if (!invalid.success) {
      expect(authFieldErrors(invalid.error)).toEqual({
        confirmPassword: 'Konfirmasi kata sandi tidak cocok',
      })
    }
  })

  it('forgot password copy does not reveal account existence', () => {
    expect(authFlowCopy.forgotSent).toContain('Jika email tersebut terdaftar')
  })

  it('uses neutral config copy and non-login fallback messages for signup and forgot-password', () => {
    expect(authUiCatalog.id.config).not.toContain('Layanan masuk')
    expect(authUiCatalog.en.config).not.toContain('Sign-in')
    expect(authUiCatalog.id.signupFailed).not.toBe(authUiCatalog.id.unknown)
    expect(authUiCatalog.en.signupFailed).not.toBe(authUiCatalog.en.unknown)
    expect(authUiCatalog.id.forgotFailed).not.toBe(authUiCatalog.id.unknown)
    expect(authUiCatalog.en.forgotFailed).not.toBe(authUiCatalog.en.unknown)
    expect(authFailureMessage('unknown', 'signup')).toBe(authFlowCopy.signupFailed)
    expect(authFailureMessage('unknown', 'forgot')).toBe(authFlowCopy.forgotFailed)
    expect(authFailureMessage('unknown', 'login')).toBe(loginCopy.unknown)
  })
})
