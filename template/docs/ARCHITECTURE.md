# Architecture

This project runs a split Cloudflare Workers architecture backed by Supabase Auth, Supabase PostgreSQL with Row-Level Security (RLS), and Cloudflare R2 for private media storage.

## Request & Data Flow

```mermaid
flowchart LR
  Browser["Browser (React 19)"] -->|"cookie only same-origin"| WebBFF["TanStack Start Web BFF"]
  WebBFF -->|"Auth REST + publishable key server-only"| Auth["Supabase Auth"]
  WebBFF -->|"inject Bearer via /api/$"| Api["Hono API Worker"]
  Api -->|"ES256 JWKS Verify"| Auth
  Api -->|"Pooled SQL (Drizzle)"| Hyperdrive["Cloudflare Hyperdrive"]
  Hyperdrive -->|"Session Pooler :5432"| Pg["Supabase Postgres (RLS)"]
  Api -->|"Private WebP Objects"| R2["Cloudflare R2"]
```

## Runtime Layers

- **Web (`apps/web`):** React 19 and TanStack Start deployed as a Cloudflare Worker (local dev on `:3760`). The web worker is the **BFF**: `/api/auth/*` holds HttpOnly session cookies, and `/api/$` proxies resource calls to the API with Bearer injection. Route loaders prefetch over the same cookie-to-proxy path. The browser **never** receives access or refresh tokens and **never** bundles client-side Supabase keys. `VITE_APP_LOCALE` sets the UI language (`'id'` or `'en'`, default `'id'`), and `OAUTH_GOOGLE_ENABLED` controls opt-in Google OAuth (hidden by default).
- **API (`apps/api`):** Hono on Cloudflare Workers (local dev on `:3761`). Validates inputs with `zod/v4-mini`, verifies Supabase JWTs via `ES256` JWKS (never `service_role`), and delegates data access to modular Drizzle repositories with in-memory implementations for unit tests. `APP_LOCALE` configures API error/message localization (`'id'` or `'en'`, default `'id'`). The API is a JWT verifier only, rather than an OAuth or login client.
- **Shared (`packages/shared`):** Shared Zod schemas (`PublicAuthSessionSchema`, `AuthErrorCodeSchema`, `CreateOrganizationInputSchema`, `AppLocaleSchema`), bilingual message catalog (`getMessages(locale)`), RBAC permission checks (`owner`, `admin`, `viewer`), and environment-driven locale/timezone helpers (`@starter/shared/locale`).

## Auth BFF & Same-Origin Proxy

1. The browser signs in through same-origin `POST /api/auth/login` (and related `/api/auth/*` routes). The web BFF exchanges credentials with Supabase Auth REST using a **server-only** publishable key and sets HttpOnly cookies (`<slug>_access`, `<slug>_refresh`, `<slug>_pkce`, `<slug>_org`, plus clearing legacy `<slug>_session`; `__Host-` prefix on HTTPS with `secure: true` on deletion).
2. UI session state comes from `GET /api/auth/session` (`PublicAuthSessionSchema`) and `/me` metadata, with **no tokens in JSON or client storage**.
3. Browser and SSR call the API only via same-origin `/api/...` with `credentials: 'same-origin'`. The proxy reads the access cookie, refreshes when near expiry, injects `Authorization: Bearer <access>`, strips upstream `Cookie`, and returns `Cache-Control: private, no-store` on session-touching responses. On Cloudflare `workerd`, `refresh-lock.ts` never awaits a `fetch()` Promise created by another `Request` context; it briefly caches plain serialized token data within the reuse window and calls `applyTokenCookies` on every request consuming refreshed tokens.
4. Google OAuth is opt-in (`OAUTH_GOOGLE_ENABLED=true`), sends `state: pkce.state` on authorize, and verifies `state` on `/api/auth/callback`.

See [ADR 0006](./adr/0006-bff-httponly-auth-session.md) (supersedes the ADR 0002 client-to-cookie sync bridge).

## Runtime RLS & Explicit Tenant Onboarding

- **Scoped `withRlsContext` transactions:** Every user-scoped and organization-scoped Drizzle query in `apps/api` runs inside a transaction executing `SELECT set_config('request.jwt.claims', json_build_object('sub', userId, 'role', 'authenticated')::text, true)` and `SET LOCAL role = 'authenticated'`.
- **Two-path Owner/Member onboarding:** Roles (`owner`, `admin`, `viewer`) live on `public.memberships` (`UNIQUE(organization_id, user_id)`), never on the global user account, so one account can hold `owner` in one organization and `admin` or `viewer` in another. Newly registered users start with zero memberships (`GET /me` returns `memberships: []` and `activeOrganizationId: null` without auto-provisioning a personal workspace) until they create an organization via `POST /organizations` (`owner`) or join an existing organization via invitation or member provisioning. See [ADR 0009](./adr/0009-explicit-owner-member-tenant-onboarding.md).
- **Narrow privileged boundary:** Owner-level database queries are strictly isolated to `auth.users` member provisioning and explicit `POST /organizations` bootstrap (`bootstrapOrganization`, creating the organization and initial `owner` membership inside a single transaction).
- **Domain-neutral baseline:** The `organizations` table contains core identity columns only (no finance-specific `currency` or `currency_scale` columns). See [ADR 0007](./adr/0007-domain-neutral-schema-and-bilingual-i18n.md).

## Database & Storage

- **Hyperdrive + Drizzle:** Production and staging API workers connect to Supabase Session Pooler (`:5432`) through Cloudflare Hyperdrive. Local development uses `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`.
- **Cloudflare R2:** Uploads are compressed to lossy WebP on the client and validated/stored in a private R2 bucket.

## Related Docs & ADRs

- [Environment Setup](./ENVIRONMENT_SETUP.md)
- [Troubleshooting Guide](./TROUBLESHOOTING.md)
- [ADR Index](./adr/README.md)
- [ADR 0001: ES256 JWKS & PostgreSQL RLS](./adr/0001-auth-es256-jwks-and-rls.md)
- [ADR 0002: SSR HttpOnly Cookie Bridge (superseded)](./adr/0002-ssr-httponly-cookie-bridge.md)
- [ADR 0003: Hyperdrive & Drizzle Modular Repositories](./adr/0003-hyperdrive-drizzle-modular-repos.md)
- [ADR 0004: R2 WebP Compression Pipeline](./adr/0004-r2-webp-compression-pipeline.md)
- [ADR 0005: Cloudflare Staging Env & CI/CD Isolation](./adr/0005-cloudflare-staging-env-and-cicd-isolation.md)
- [ADR 0006: BFF HttpOnly Auth Session](./adr/0006-bff-httponly-auth-session.md)
- [ADR 0007: Domain-Neutral Schema & Bilingual i18n](./adr/0007-domain-neutral-schema-and-bilingual-i18n.md)
- [ADR 0008: API Worker Auth BFF](./adr/0008-api-worker-auth-bff.md)
- [ADR 0009: Explicit Owner/Member Tenant Onboarding](./adr/0009-explicit-owner-member-tenant-onboarding.md)
