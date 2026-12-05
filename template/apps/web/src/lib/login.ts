import { getMessages, resolveLocale, type AppLocale } from '@starter/shared/i18n'
import { z } from 'zod/v4-mini'

export const authUiCatalog = {
  id: {
    invalidEmail: 'Masukkan email yang valid',
    passwordMin: 'Kata sandi minimal 8 karakter',
    passwordMismatch: 'Konfirmasi kata sandi tidak cocok',
    credentials: 'Email atau kata sandi tidak cocok.',
    network: 'Tidak bisa menghubungi server. Coba lagi.',
    expired: 'Sesi Anda sudah berakhir. Masuk kembali.',
    config: 'Layanan autentikasi belum terkonfigurasi. Hubungi administrator.',
    unknown: 'Tidak bisa masuk. Coba lagi.',
    profile: 'Tidak bisa memuat profil. Coba lagi.',
    profileUnavailable: 'Profil pengguna belum tersedia saat ini. Coba lagi nanti.',
    forbidden: 'Anda tidak punya akses untuk sumber daya ini.',
    signupSuccess: 'Akun dibuat. Periksa email Anda untuk konfirmasi sebelum masuk.',
    signupFailed: 'Tidak bisa membuat akun. Coba lagi.',
    forgotSent:
      'Jika email tersebut terdaftar, kami telah mengirim tautan untuk mengatur ulang kata sandi.',
    forgotFailed: 'Tidak bisa mengirim tautan atur ulang kata sandi. Coba lagi.',
    resetSuccess: 'Kata sandi berhasil diperbarui. Silakan masuk kembali.',
    resetInvalid: 'Tautan atur ulang tidak valid atau sudah kedaluwarsa. Minta tautan baru.',
    updateEmailFailed: 'Gagal memperbarui email autentikasi.',
    updatePasswordFailed: 'Gagal memperbarui kata sandi.',
    login: {
      title: 'Masuk',
      email: 'Email',
      password: 'Kata sandi',
      submit: 'Masuk',
      pending: 'Memeriksa akun...',
      or: 'atau',
      google: 'Lanjutkan dengan Google',
      forgot: 'Lupa kata sandi?',
      noAccount: 'Belum punya akun?',
      signup: 'Daftar',
    },
    signup: {
      title: 'Daftar',
      email: 'Email',
      password: 'Kata sandi',
      confirmPassword: 'Konfirmasi kata sandi',
      submit: 'Daftar',
      pending: 'Membuat akun...',
      haveAccount: 'Sudah punya akun?',
      login: 'Masuk',
    },
    forgot: {
      title: 'Lupa kata sandi',
      intro: 'Masukkan email akun Anda. Kami akan mengirim tautan untuk mengatur ulang kata sandi.',
      email: 'Email',
      submit: 'Kirim tautan',
      pending: 'Mengirim tautan...',
      back: 'Kembali ke halaman masuk',
    },
    reset: {
      title: 'Atur ulang kata sandi',
      password: 'Kata sandi baru',
      confirmPassword: 'Konfirmasi kata sandi',
      submit: 'Simpan kata sandi',
      pending: 'Menyimpan...',
      login: 'Masuk',
      newLink: 'Minta tautan baru',
    },
  },
  en: {
    invalidEmail: 'Enter a valid email',
    passwordMin: 'Password must be at least 8 characters',
    passwordMismatch: 'Password confirmation does not match',
    credentials: 'Email or password does not match.',
    network: 'Cannot reach the server. Try again.',
    expired: 'Your session has ended. Sign in again.',
    config: 'Authentication is not configured. Contact your administrator.',
    unknown: 'Unable to sign in. Try again.',
    profile: 'Unable to load profile. Try again.',
    profileUnavailable: 'User profile is not available right now. Try again later.',
    forbidden: 'You do not have access to this resource.',
    signupSuccess: 'Account created. Check your email to confirm before signing in.',
    signupFailed: 'Unable to create account. Try again.',
    forgotSent: 'If that email is registered, we have sent a link to reset your password.',
    forgotFailed: 'Unable to send password reset link. Try again.',
    resetSuccess: 'Password updated successfully. Please sign in again.',
    resetInvalid: 'The reset link is invalid or has expired. Request a new link.',
    updateEmailFailed: 'Failed to update the authentication email.',
    updatePasswordFailed: 'Failed to update the password.',
    login: {
      title: 'Sign in',
      email: 'Email',
      password: 'Password',
      submit: 'Sign in',
      pending: 'Checking account...',
      or: 'or',
      google: 'Continue with Google',
      forgot: 'Forgot password?',
      noAccount: "Don't have an account?",
      signup: 'Sign up',
    },
    signup: {
      title: 'Sign up',
      email: 'Email',
      password: 'Password',
      confirmPassword: 'Confirm password',
      submit: 'Sign up',
      pending: 'Creating account...',
      haveAccount: 'Already have an account?',
      login: 'Sign in',
    },
    forgot: {
      title: 'Forgot password',
      intro: 'Enter your account email. We will send you a link to reset your password.',
      email: 'Email',
      submit: 'Send link',
      pending: 'Sending link...',
      back: 'Back to sign in',
    },
    reset: {
      title: 'Reset password',
      password: 'New password',
      confirmPassword: 'Confirm password',
      submit: 'Save password',
      pending: 'Saving...',
      login: 'Sign in',
      newLink: 'Request a new link',
    },
  },
} as const satisfies Record<AppLocale, unknown>

export const appLocale: AppLocale = resolveLocale(import.meta.env.VITE_APP_LOCALE)
export const authUi = authUiCatalog[appLocale]
const sharedAuth = getMessages(appLocale).auth

export const loginSchema = z.object({
  email: z.string().check(z.trim(), z.email(authUi.invalidEmail)),
  password: z.string().check(z.minLength(8, authUi.passwordMin)),
})

export type LoginCredentialsDTO = z.infer<typeof loginSchema>

export const loginCopy = {
  credentials: authUi.credentials,
  network: authUi.network,
  expired: authUi.expired,
  config: authUi.config,
  unknown: authUi.unknown,
  profile: authUi.profile,
  profileUnavailable: authUi.profileUnavailable,
  forbidden: authUi.forbidden,
  rateLimit: sharedAuth.rateLimited,
  validation: sharedAuth.validation,
} as const

export const LOGIN_FAILURE_KIND_LIST = [
  'credentials',
  'network',
  'config',
  'rateLimit',
  'validation',
  'unknown',
] as const

export const LoginFailureKindDTOSchema = z.union([
  z.literal('credentials'),
  z.literal('network'),
  z.literal('config'),
  z.literal('rateLimit'),
  z.literal('validation'),
  z.literal('unknown'),
])

export type LoginFailureKind = z.infer<typeof LoginFailureKindDTOSchema>

export type AuthFailureContext = 'login' | 'signup' | 'forgot' | 'reset'

export function authFailureMessage(
  kind: LoginFailureKind,
  context: AuthFailureContext = 'login',
): string {
  if (kind === 'credentials') return loginCopy.credentials
  if (kind === 'network') return loginCopy.network
  if (kind === 'config') return loginCopy.config
  if (kind === 'rateLimit') return loginCopy.rateLimit
  if (kind === 'validation') return loginCopy.validation
  if (context === 'signup') return authUi.signupFailed
  if (context === 'forgot') return authUi.forgotFailed
  if (context === 'reset') return authUi.resetInvalid
  return loginCopy.unknown
}

export function loginFailureMessage(kind: LoginFailureKind) {
  return authFailureMessage(kind, 'login')
}

export class LoginError extends Error {
  readonly kind: LoginFailureKind

  constructor(kind: LoginFailureKind, message?: string) {
    super(message ?? loginFailureMessage(kind))
    this.name = 'LoginError'
    this.kind = kind
  }
}

const RATE_LIMIT_CODES = ['over_email_send_rate_limit', 'over_request_rate_limit', 'rate_limited']
const CONFIG_ERROR_CODES = ['config', 'auth_config_missing']
const CONFIG_MESSAGE_FRAGMENTS = [
  'not configured',
  'not fully configured',
  'belum terkonfigurasi',
  'konfigurasi autentikasi',
  'konfigurasi',
]

export function isRateLimitSignal(error: {
  message?: string
  status?: number
  code?: string
}): boolean {
  if (error.status === 429) return true
  const haystack = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase()
  return RATE_LIMIT_CODES.some((code) => haystack.includes(code))
}

export function isAuthConfigSignal(error: { message?: string; code?: string }): boolean {
  const code = error.code?.trim().toLowerCase()
  if (code && CONFIG_ERROR_CODES.includes(code)) return true
  const message = (error.message ?? '').toLowerCase()
  return CONFIG_MESSAGE_FRAGMENTS.some((fragment) => message.includes(fragment))
}

export function classifyLoginError(
  error: { message?: string; status?: number; code?: string } | null | undefined,
) {
  if (!error) return 'unknown' satisfies LoginFailureKind
  if (isRateLimitSignal(error)) return 'rateLimit' satisfies LoginFailureKind
  if (error.status === 503) {
    return (isAuthConfigSignal(error) ? 'config' : 'network') satisfies LoginFailureKind
  }
  const message = (error.message ?? '').toLowerCase()
  if (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('fetch failed') ||
    error.status === 0
  ) {
    return 'network' satisfies LoginFailureKind
  }
  if (
    error.status === 401 ||
    message.includes('invalid login') ||
    message.includes('invalid credentials') ||
    message.includes('email or password')
  ) {
    return 'credentials' satisfies LoginFailureKind
  }
  return 'unknown' satisfies LoginFailureKind
}

export function classifyThrown(error: unknown): LoginFailureKind {
  if (error instanceof LoginError) return error.kind
  if (error instanceof Error) {
    const message = error.message.toLowerCase()
    if (
      message.includes('failed to fetch') ||
      message.includes('network') ||
      message.includes('fetch failed')
    ) {
      return 'network'
    }
  }
  return 'unknown'
}

export function loginFieldErrors(error: z.core.$ZodError) {
  const fields: { email?: string; password?: string } = {}
  for (const issue of error.issues) {
    const key = issue.path[0]
    if ((key === 'email' || key === 'password') && !fields[key]) {
      fields[key] = issue.message
    }
  }
  return fields
}

const emailField = z.string().check(z.trim(), z.email(authUi.invalidEmail))
const newPasswordField = z.string().check(z.minLength(8, authUi.passwordMin))

export const signupSchema = z
  .object({
    email: emailField,
    password: newPasswordField,
    confirmPassword: z.string(),
  })
  .check(
    z.refine((value) => value.password === value.confirmPassword, {
      message: authUi.passwordMismatch,
      path: ['confirmPassword'],
    }),
  )

export const forgotPasswordSchema = z.object({ email: emailField })

export const resetPasswordSchema = z
  .object({
    password: newPasswordField,
    confirmPassword: z.string(),
  })
  .check(
    z.refine((value) => value.password === value.confirmPassword, {
      message: authUi.passwordMismatch,
      path: ['confirmPassword'],
    }),
  )

export type AuthFieldErrors = {
  email?: string
  password?: string
  confirmPassword?: string
}

export function authFieldErrors(error: z.core.$ZodError): AuthFieldErrors {
  const fields: AuthFieldErrors = {}
  for (const issue of error.issues) {
    const key = issue.path[0]
    if ((key === 'email' || key === 'password' || key === 'confirmPassword') && !fields[key]) {
      fields[key] = issue.message
    }
  }
  return fields
}

export const authFlowCopy = {
  signupSuccess: authUi.signupSuccess,
  signupFailed: authUi.signupFailed,
  forgotSent: authUi.forgotSent,
  forgotFailed: authUi.forgotFailed,
  resetSuccess: authUi.resetSuccess,
  resetInvalid: authUi.resetInvalid,
} as const

export const LOGIN_CALLBACK_ERROR_LIST = [
  'rate_limited',
  'config',
  'pkce_missing',
  'oauth_failed',
  'otp_expired',
] as const

export type LoginCallbackError = (typeof LOGIN_CALLBACK_ERROR_LIST)[number]

export function parseLoginCallbackError(value: unknown): LoginCallbackError | undefined {
  return LOGIN_CALLBACK_ERROR_LIST.find((item) => item === value)
}

export function loginCallbackErrorMessage(error: LoginCallbackError): string {
  if (error === 'rate_limited') return sharedAuth.rateLimited
  if (error === 'config') return sharedAuth.config
  if (error === 'pkce_missing') return sharedAuth.pkceMissing
  if (error === 'oauth_failed') return sharedAuth.oauthFailed
  return sharedAuth.otpExpired
}
