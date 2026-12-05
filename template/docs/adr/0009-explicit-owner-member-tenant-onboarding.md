# 0009: Onboarding Tenant Eksplisit Owner dan Member tanpa Auto-Provision

- **Status**: Accepted
- **Date**: 2026-12-05

## Context

[ADR 0007](./0007-domain-neutral-schema-and-bilingual-i18n.md) sempat memperkenalkan auto-provision workspace personal (`ensureOnboardedPrincipal` dan `ensureDefaultOrganization`) pada pemanggilan `GET /me` pertama bagi pengguna yang belum memiliki keanggotaan di `public.memberships`.

Pada model multi-tenant dua jalur (Owner yang membuat organisasi baru dan Member yang bergabung lewat undangan), pembuatan organisasi otomatis di `GET /me` menimbulkan efek samping berikut:

- Pengguna yang mendaftar untuk menerima undangan ke organisasi yang sudah ada langsung mendapat organisasi kosong yang tidak diinginkan.
- Alur onboarding tidak membedakan pembuat organisasi (`owner`) dari anggota undangan (`admin`/`viewer`), sehingga UI dan API sulit memisahkan kondisi belum tergabung ke organisasi mana pun.

Di saat yang sama, peran (`owner`, `admin`, `viewer`) disimpan per organisasi pada `public.memberships` dengan constraint `UNIQUE(organization_id, user_id)`, bukan pada akun pengguna global, sehingga satu akun dapat menjadi `owner` di satu organisasi sekaligus member di organisasi lain.

## Decision

1. **Hapus Auto-Provision Diam-Diam di `GET /me`**: `GET /me` (`apps/api/src/routes/me.ts`) hanya mengembalikan status principal saat ini, termasuk `memberships: []` dan `activeOrganizationId: null` bagi pengguna yang baru mendaftar. Helper `ensureOnboardedPrincipal`, metode repository `ensureDefaultOrganization`, dan kunci `defaultWorkspaceName` pada `@starter/shared/i18n` dihapus dari template.
2. **Onboarding Tenant Dua Jalur yang Eksplisit**: Pengguna tanpa keanggotaan (`memberships: []`) masuk ke organisasi melalui salah satu dari dua jalur eksplisit:
   - **Jalur Owner**: Memanggil `POST /organizations` (`createOrganization` / `bootstrapOrganization`) untuk membuat organisasi baru dan langsung menerima keanggotaan `owner` dalam batas transaksi istimewa yang terdokumentasi di [ADR 0001](./0001-auth-es256-jwks-and-rls.md).
   - **Jalur Member**: Menerima undangan atau ditambahkan oleh `owner`/`admin` ke organisasi yang sudah ada pada `public.memberships`.
3. **Peran Terikat ke Keanggotaan Organisasi**: Skema `public.memberships` (`UNIQUE(organization_id, user_id)`) menjadi satu-satunya sumber kebenaran peran. Akun pengguna global tetap netral tanpa flag peran organisasi.

## Alternatives Considered

- **Mempertahankan Auto-Provision di `GET /me` dengan Flag Opt-Out**: Menambah percabangan query parameter atau metadata signup yang rapuh saat alur login/OAuth memanggil `/me` lebih awal sebelum keputusan onboarding.
- **Membuat Organisasi saat Trigger Auth Signup**: Tetap menciptakan workspace yatim bagi pengguna yang sebenarnya mendaftar untuk bergabung sebagai member lewat undangan.

## Consequences

### Positif

- Pengguna baru yang ingin bergabung ke organisasi yang sudah ada tidak lagi dibebani workspace personal kosong.
- Batas antara status belum terhubung ke organisasi (`memberships: []`) dan kepemilikan organisasi eksplisit (`POST /organizations`) menjadi deterministik di API, test RLS, dan frontend.
- Satu akun dapat berpindah antar-organisasi dengan peran berbeda (`owner` vs `viewer`/`admin`) tanpa konflik identitas global.

### Negatif / Trade-off

- Frontend wajib menyediakan layar atau langkah onboarding eksplisit ketika `GET /me` mengembalikan `memberships: []` agar pengguna baru tidak berhenti di halaman kosong.
