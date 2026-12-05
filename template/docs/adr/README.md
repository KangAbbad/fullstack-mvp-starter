# Architecture Decision Records (ADR)

Dokumen di direktori ini mencatat keputusan arsitektur inti pada starter kit agar developer maupun AI agent memahami alasan di balik pola yang dipilih dan tidak melakukan regresi arsitektur.

## Kapan ADR Perlu Dibuat?

Buat ADR baru saat mengambil keputusan yang **berdampak lintas modul atau mahal untuk dibalik**, misalnya:

- Perubahan mekanisme autentikasi, otorisasi, atau batas keamanan (RLS, JWT, cookie/session).
- Perubahan model persistensi, koneksi database, atau kontrak repository.
- Perubahan batas integrasi antar-runtime (SSR worker, API worker, storage, external service).
- Pengenalan dependensi atau pipeline pemrosesan data yang memengaruhi build, deployment, atau kompatibilitas runtime.

Keputusan lokal yang mudah diubah (penamaan helper internal, refactor UI komponen tunggal, atau penyesuaian copy) tidak memerlukan ADR.

## Cara Menambahkan ADR

1. Salin [0000-template.md](./0000-template.md) dengan nomor urut berikutnya (`0006-judul-singkat.md`).
2. Isi setiap bagian secara ringkas dan berbasis prinsip tanpa filler.
3. Daftarkan ADR baru pada tabel indeks di bawah ini.

## Indeks ADR

| No                                                          | Judul                                                                         | Status                                                    | Tanggal    |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------- | ---------- |
| [0000](./0000-template.md)                                  | Template ADR                                                                  | Template                                                  | 2026-12-02 |
| [0001](./0001-auth-es256-jwks-and-rls.md)                   | Verifikasi JWT ES256 JWKS dan PostgreSQL RLS tanpa `service_role`             | Accepted                                                  | 2026-12-02 |
| [0002](./0002-ssr-httponly-cookie-bridge.md)                | HttpOnly Cookie Session Bridge untuk SSR TanStack Start                       | Superseded by [0006](./0006-bff-httponly-auth-session.md) | 2026-12-02 |
| [0003](./0003-hyperdrive-drizzle-modular-repos.md)          | Cloudflare Hyperdrive, Drizzle Modular Repositories, dan In-Memory Repository | Accepted                                                  | 2026-12-02 |
| [0004](./0004-r2-webp-compression-pipeline.md)              | Pipeline Upload R2 dengan Kompresi Lossy WebP                                 | Accepted                                                  | 2026-12-02 |
| [0005](./0005-cloudflare-staging-env-and-cicd-isolation.md) | Isolasi Environment Staging Cloudflare Workers dan CI/CD                      | Accepted                                                  | 2026-12-03 |
| [0006](./0006-bff-httponly-auth-session.md)                 | BFF HttpOnly Auth Session (TanStack + RFC 10017)                              | Superseded by [0008](./0008-api-worker-auth-bff.md)       | 2026-12-03 |
| [0007](./0007-domain-neutral-schema-and-bilingual-i18n.md)  | Skema Baseline Netral Domain dan Lokalisasi Dwi-Bahasa (`id`/`en`)            | Accepted                                                  | 2026-12-05 |
| [0008](./0008-api-worker-auth-bff.md)                       | Auth BFF Dimiliki `apps/api` dengan Two-Way Cookie Forwarding                 | Accepted                                                  | 2026-12-05 |
| [0009](./0009-explicit-owner-member-tenant-onboarding.md)   | Onboarding Tenant Eksplisit Owner dan Member tanpa Auto-Provision             | Accepted                                                  | 2026-12-05 |
