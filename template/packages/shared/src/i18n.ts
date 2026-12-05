import { z } from 'zod/v4-mini'

export const APP_LOCALE_LIST = ['id', 'en'] as const
export const AppLocaleSchema = z.enum(['id', 'en'])
export type AppLocale = z.infer<typeof AppLocaleSchema>
export const DEFAULT_APP_LOCALE: AppLocale = 'id'

/** Resolves a raw value (e.g. `APP_LOCALE`) to `'id' | 'en'`, falling back to `'id'`. */
export function resolveLocale(value?: string | null): AppLocale {
  const base = value?.trim().toLowerCase().split(/[-_]/)[0]
  const parsed = AppLocaleSchema.safeParse(base)
  return parsed.success ? parsed.data : DEFAULT_APP_LOCALE
}

const id = {
  auth: {
    rateLimited: 'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.',
    config: 'Konfigurasi autentikasi belum lengkap.',
    credentials: 'Email atau kata sandi salah.',
    pkceMissing: 'Sesi masuk tidak valid atau kedaluwarsa. Silakan ulangi.',
    oauthFailed: 'Masuk dengan penyedia eksternal gagal.',
    otpExpired: 'Kode verifikasi kedaluwarsa atau tidak valid.',
    validation: 'Data yang dikirim tidak valid.',
  },
  api: {
    validation: 'Data yang dikirim tidak valid.',
    unauthorized: 'Autentikasi diperlukan.',
    forbidden: 'Anda tidak memiliki akses untuk tindakan ini.',
    notFound: 'Data tidak ditemukan.',
    conflict: 'Data bertentangan dengan data yang sudah ada.',
    notImplemented: 'Fitur belum tersedia.',
    databaseUnavailable: 'Database tidak tersedia.',
    internal: 'Terjadi kesalahan internal.',
  },
  rbac: {
    ownerRequired: 'Hanya owner yang dapat melakukan tindakan ini.',
    adminRequired: 'Hanya owner atau admin yang dapat melakukan tindakan ini.',
    notMember: 'Anda bukan anggota organisasi ini.',
  },
  member: {
    created: 'Anggota berhasil ditambahkan.',
    updated: 'Anggota berhasil diperbarui.',
    removed: 'Anggota berhasil dihapus.',
    notFound: 'Anggota tidak ditemukan.',
    lastOwner: 'Organisasi harus memiliki setidaknya satu owner.',
    emailExists: 'Email sudah terdaftar.',
  },
  organization: {
    created: 'Organisasi berhasil dibuat.',
    notFound: 'Organisasi tidak ditemukan.',
    nameRequired: 'Nama organisasi wajib diisi.',
    nameTooLong: 'Nama organisasi maksimal 120 karakter.',
  },
  shell: {
    users: 'Pengguna',
    auditLogs: 'Riwayat audit',
  },
}

type Dict = typeof id

const en: Dict = {
  auth: {
    rateLimited: 'Too many attempts. Please try again shortly.',
    config: 'Authentication is not fully configured.',
    credentials: 'Invalid email or password.',
    pkceMissing: 'Sign-in session is invalid or expired. Please retry.',
    oauthFailed: 'Sign-in with the external provider failed.',
    otpExpired: 'Verification code is expired or invalid.',
    validation: 'The submitted data is invalid.',
  },
  api: {
    validation: 'The submitted data is invalid.',
    unauthorized: 'Authentication is required.',
    forbidden: 'You do not have access to perform this action.',
    notFound: 'Resource not found.',
    conflict: 'The data conflicts with existing data.',
    notImplemented: 'This feature is not available yet.',
    databaseUnavailable: 'Database is unavailable.',
    internal: 'An internal error occurred.',
  },
  rbac: {
    ownerRequired: 'Only an owner can perform this action.',
    adminRequired: 'Only an owner or admin can perform this action.',
    notMember: 'You are not a member of this organization.',
  },
  member: {
    created: 'Member added successfully.',
    updated: 'Member updated successfully.',
    removed: 'Member removed successfully.',
    notFound: 'Member not found.',
    lastOwner: 'An organization must keep at least one owner.',
    emailExists: 'Email is already registered.',
  },
  organization: {
    created: 'Organization created successfully.',
    notFound: 'Organization not found.',
    nameRequired: 'Organization name is required.',
    nameTooLong: 'Organization name must be at most 120 characters.',
  },
  shell: {
    users: 'Users',
    auditLogs: 'Audit log',
  },
}

export type Messages = Dict

const catalog: Record<AppLocale, Messages> = { id, en }

export function getMessages(locale?: AppLocale | string | null): Messages {
  return catalog[resolveLocale(locale)]
}
