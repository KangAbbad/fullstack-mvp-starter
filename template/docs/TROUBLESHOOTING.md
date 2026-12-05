# Troubleshooting

Common issues across local development, staging, and production deployments. For initial setup steps, see [Environment Setup](./ENVIRONMENT_SETUP.md) and [Architecture](./ARCHITECTURE.md).

## 1. CORS Errors (`Access-Control-Allow-Origin` / Preflight Failures)

**Symptoms:** Browser requests to `apps/api` fail with CORS errors or blocked `OPTIONS` preflight responses.

**Cause:** Cross-origin calls to the API with `Authorization` still require an exact `WEB_ORIGIN` allowlist (no `*`). Under the BFF model, the browser should prefer same-origin `/api/...` (service binding / proxy) so CORS is a fallback path only.

**Fix:**

1. Prefer same-origin `/api` from the web app so the web proxy forwards `HttpOnly` cookies to the API BFF; avoid pointing the browser at a cross-origin `VITE_API_URL` for authenticated traffic.
2. If a fallback cross-origin path is still used, check `WEB_ORIGIN` in `apps/api/.dev.vars` (local) or Cloudflare Worker variables (staging/production).
3. Include all active frontend origins as a comma-separated list without trailing slashes, for example:
   `WEB_ORIGIN=http://localhost:3760,http://127.0.0.1:3760`
4. Restart `wrangler dev` after editing `apps/api/.dev.vars`.

## 2. Session Cookie & `workerd` Refresh Issues

**Symptoms:** SSR renders an unauthenticated state or redirects to `/login` even though login appeared to succeed, DevTools does not show HttpOnly cookies (`<slug>_access`, `<slug>_refresh`, `<slug>_org`), or Cloudflare Workers logs `Cannot perform I/O on behalf of a different request`.

**Causes & Fixes:**

- **Host mismatch (`localhost` vs `127.0.0.1`):** Browsers treat `localhost` and `127.0.0.1` as different cookie hosts. Open the web app consistently on `localhost` (recommended: `http://localhost:3760`).
- **`Secure` / `__Host-` on HTTP or missing `secure: true` on delete:** Staging/production set `Secure` (and prefer `__Host-`) cookies over HTTPS. Local HTTP uses non-`__Host-` names and omits `Secure` when `ENVIRONMENT=development`. When deleting `__Host-*` cookies, `deleteCookie` must always pass `secure: true` per RFC 6265bis.
- **Wrong auth surface:** Login must go through same-origin `/api/auth/*` on the web worker (which proxies to `/auth/*` on `apps/api`). The browser must not call `*.supabase.co/auth` or hold tokens in `localStorage`.
- **Stale session snapshot:** After switching Supabase projects or user accounts, clear browser cookies for `localhost:3760` (`<slug>_access`, `<slug>_refresh`, `<slug>_pkce`, `<slug>_org`).
- **Cross-request Promise sharing on `workerd`:** Never await a `fetch()` Promise created by another `Request` context inside `refresh-lock.ts`. Only cache plain serialized token payloads briefly within the reuse window and call `applyTokenCookies` on each request that consumes refreshed tokens.

## 3. Cloudflare Hyperdrive Cache & Connection Errors

**Symptoms:**

- Queries return stale rows right after a write or RLS policy change.
- Drizzle or `postgres-js` fails with prepared-statement errors (`prepared statement "..." already exists` or `does not exist`).
- Local API fails to connect to Supabase.

**Fixes:**

- **Disable query caching for RLS-scoped reads:** Hyperdrive caching is unsafe for per-user RLS queries unless explicitly partitioned. Keep Hyperdrive query caching disabled on the Hyperdrive config.
- **Use Session Pooler port `5432` (not `6543`):** Supabase Transaction Pooler (`:6543`) breaks prepared statements used by Drizzle. Use Session Pooler (`:5432`) in both `DATABASE_URL` and `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`.
- **URL-encode special characters in DB passwords:** Characters like `@`, `#`, `/`, or `?` in the database password break URI parsing. Re-run `setup:staging` or encode the password with `encodeURIComponent(...)`.

## 4. PostgreSQL RLS Denials (`403` or Empty Query Results)

**Symptoms:** Authenticated API calls return `403 Forbidden`, empty arrays, or `new row violates row-level security policy`.

**Checks:**

1. **Token validity & JWKS:** Verify `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are configured on the **API** worker (`apps/api/.dev.vars` or `apps/api` wrangler secrets) for the same Supabase project so JWKS matches tokens issued by Auth REST. Keep `apps/web` and client bundles free of Supabase keys.
2. **Scoped `withRlsContext` transaction:** Every user-scoped and organization-scoped Drizzle query must run inside `withRlsContext`, which executes `SELECT set_config('request.jwt.claims', ...)` and `SET LOCAL role = 'authenticated'` in the same transaction. Queries outside `withRlsContext` run without `auth.uid()` claims and will fail RLS checks.
3. **Explicit Owner/Member onboarding:** A newly signed-up user starts with zero rows in `memberships`; `GET /me` returns `memberships: []` and does not auto-provision a personal workspace. The user must either create an organization via `POST /organizations` (`owner` membership) or accept an invitation / be added as a member of an existing organization. Multi-tenant endpoints require an active organization membership (`owner`, `admin`, or `viewer`) and a matching `organizationId` / `x-organization-id` header.
4. **Proxy cookie forwarding:** Confirm the browser hits same-origin `/api/...` so the web proxy forwards `HttpOnly` cookies to `apps/api`. A missing or expired cookie yields `401` before RLS runs.

## 5. Supabase Email Rate Limits (`429`), Email Validation, & PKCE Callback Errors

**Symptoms:** Signup or password reset returns `429` (`over_email_send_rate_limit` / `rate_limited`), signup fails with `email_address_invalid`, or OAuth / email confirmation redirects back to `/login?error=pkce_missing` or `/login?error=oauth_failed`.

**Fixes:**

- **Email rate limit (`429 over_email_send_rate_limit`):** The built-in Supabase mailer is capped at `2` emails per hour and restricted to project team members.
  - **Staging UAT:** Disable **Confirm email** under **Supabase Dashboard -> Authentication -> Providers -> Email** during staging UAT so repeated signup tests do not hit the hourly cap, or wait for the rate-limit window to reset before retrying `/signup` or `/forgot-password`.
  - **Production cutover:** Configure Custom SMTP under **Supabase Dashboard -> Project Settings -> Authentication -> SMTP Settings** and re-enable **Confirm email** before going live.
- **Invalid email domain (`email_address_invalid`):** Supabase checks email domains against DNS MX records and rejects placeholder or non-existent test domains (such as `@example.test` or unresolvable local domains). Use real DNS-resolvable domains for UAT and signup verification.
- **PKCE `state` or verifier missing (`pkce_missing` / `oauth_failed`):**
  1. Confirm **Supabase Dashboard -> Authentication -> URL Configuration -> Redirect URLs** includes the exact BFF callback (`http://localhost:3760/api/auth/callback` locally, and `https://<your-domain>/api/auth/callback` in staging/production).
  2. Start and finish the OAuth/PKCE flow on the exact same host (`localhost` vs `127.0.0.1`) so the short-lived HttpOnly `<slug>_pkce` cookie is sent back to `/api/auth/callback`.
  3. If the Google login button does not appear on `/login`, verify `OAUTH_GOOGLE_ENABLED=true` is set in `apps/api/.dev.vars` (or `apps/api` Cloudflare Worker secrets) and the Google provider is enabled in Supabase Auth.
