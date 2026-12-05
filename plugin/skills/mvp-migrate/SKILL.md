---
name: mvp-migrate
description: Safely migrates an existing web application repository to the fullstack-mvp architecture (React 19, TanStack Start, Hono, Drizzle modular repositories, Cloudflare Workers + Hyperdrive + R2, Supabase Auth ES256 JWKS + RLS, shadcn/ui, Zero CLS, and CI/CD). Guides gap auditing, non-destructive data preservation, repo-scoped MCP setup, /strategy-handoff-breakdown, /swarm parallel execution, feature parity checks, and production cutover.
---

# MVP Architecture Migration Workflow

Use this skill when migrating an existing project repository to the `fullstack-mvp` architecture. Follow every phase in order.

## Explicit Invariants

- NEVER edit code in Phase 1, and NEVER move past a phase gate without explicit user approval (`discuss-before-edit`).
- NEVER perform destructive schema or data changes against live databases. Migrations are additive, idempotent, and preceded by a staging and production backup.
- NEVER lose existing behavior: every existing route, role permission, and business workflow keeps 100% parity.
- NEVER use the `service_role` key in the API auth BFF `/api/auth/*` session path.
- NEVER put `VITE_`-prefixed Supabase keys in `apps/web/.env.local` or the Vite client bundle; `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` live only in `apps/api` (`apps/api/.dev.vars` / API Worker secrets), never in `apps/web`.
- NEVER ask for, print, or store secrets in chat. Secrets go through the user's own terminal (`setup:*` scripts) or `stdin`.
- NEVER use a Cloudflare User API Token for CI/CD. `CLOUDFLARE_API_TOKEN` is an Account API Token.
- NEVER run `gh auth switch` (it mutates `~/.config/gh/hosts.yml` globally across workspaces). Pass per-process `GH_TOKEN="$(gh auth token -h github.com -u <owner>)" gh ...`.
- ALWAYS scan `docs/adr/` for the current highest `NNNN` number before assigning any new ADR numbers.
- ALWAYS read the repo's actual local web port from `apps/web/vite.config.ts` or `WEB_ORIGIN` before stating Supabase Site URL and Redirect URLs (include `{WEB_ORIGIN}/api/auth/callback`). Never assume one.
- ALWAYS format each Human-Only Checklist item with: status label, target file or CLI command, exact official dashboard path, gotchas, official docs link, truthful verification, and one closing completion signal for the whole checklist.
- ALWAYS end Phase 1 by recommending `/strategy-handoff-breakdown` once the audit and decisions are approved.
- NEVER replace real UI interaction in browser verification with `evaluate_script(fetch(...))`.

## Adaptive Principles

- Fit the target architecture to what the audit finds. Keep the repo's package manager, brand, and shell unless the user chooses otherwise.
- Record only cross-cutting or hard-to-reverse migration decisions as ADRs.
- Verify third-party and vendor behavior against official documentation before writing code or setup steps.
- Branch names, preset codes, ports, wave layouts, and secret lists in this skill are illustrative only. Adapt them to the active project, except where an Explicit Invariant says otherwise.

## Phase 1: Audit & Gap Matrix (Read-Only: No Code Edits)

1. Inspect the existing repository thoroughly (including any existing `docs/adr/` records):
   - Runtime, package manager, workspace layout (single-app vs monorepo), and build/lint/test tooling.
   - Database schema, existing migrations, RLS coverage, auth mechanism, and file storage.
   - API layer, data-fetching patterns (flag bulk/client-side pagination), and shared validation contracts.
   - Frontend routing, UI library/design system, role ergonomics across viewports, skeleton/CLS behavior, and CI/CD workflows.
2. Produce a structured **Gap & Risk Matrix** comparing the current repository against the target `fullstack-mvp` invariants, including:
   - **Data Preservation Plan:** confirm all database migrations will be additive and non-destructive so existing production data and active sessions are never lost.
   - **Feature Inventory:** list every existing route, role permission, and business workflow that must retain 100% parity after migration.
   - **Initial ADRs (`docs/adr/`):** scan `docs/adr/` for the highest existing `NNNN` number first so new ADRs start at `max + 1`, and record any cross-cutting or hard-to-reverse migration decisions (such as auth/session cutover, persistence/RLS changes, or shell/layout adaptation) so target invariants stay explicit without locking the repository to a single app archetype.
3. Confirm key migration decisions with the user before writing code:
   - **Migration strategy:** in-place on a feature branch (for example, illustrative: `refactor/mvp-architecture` from `staging`) vs side-by-side fresh scaffold with module-by-module porting.
   - **Visual theme:** preserve the existing brand/design system or apply a `shadcn/ui` preset (the starter's active preset in `.agents/rules/project-context.md`, or a custom one from `https://ui.shadcn.com/create`).
   - **Tenant onboarding model:** choose and design explicit **2-path Owner/Member onboarding** (neutral signup, roles attached to `public.memberships` with `UNIQUE(organization_id, user_id)` so one account can hold Owner and Member roles across different organizations, `POST /organizations` for Owners, invitation acceptance for Members, or an invite-only seed for internal tools) so newly signed-up users never hit a dead-end screen. NEVER silently auto-provision a personal workspace on `GET /me`.
   - **Package manager:** keep the repo's current package manager (`bun`, `pnpm`, or `npm`) or migrate to `bun`.
4. **Mandatory Closing Recommendation:** Once the audit and migration decisions are approved, conclude by explicitly recommending `/strategy-handoff-breakdown` to split the migration into conflict-free parallel task files under `docs/handoff/{YYYYMMDD}-mvp-migration/`.

## Phase 2: Infrastructure & Human-Only Gate #1

Before migrating features against live staging:

1. Check whether project MCP servers (`cloudflare-<slug>`, `supabase-<slug>-stg`, `supabase-<slug>-prod`) are registered in `~/.gemini/config/mcp_config.json` (and documented in `.agents/mcp_config.example.json`). Add them if missing.
2. **Env placement matrix (`.dev.vars` vs `.env.local`):**
   - `apps/web`: holds no Supabase secrets; it only forwards `Cookie` / `Set-Cookie` through the `/api/*` Service Binding.
   - `apps/web/.env.local`: Vite client build non-secret vars (`VITE_APP_LOCALE`, optional `VITE_API_URL` fallback). Never place Supabase keys here.
   - `apps/api/.dev.vars`: API Worker runtime and auth BFF (`ENVIRONMENT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, optional `OAUTH_GOOGLE_ENABLED`, `DATABASE_URL`, `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`, `WEB_ORIGIN`, `APP_LOCALE`, and third-party API secrets).
   - `apps/api/.env.local`: Drizzle CLI (`drizzle-kit`, `db:migrate`, `db:seed`) and E2E runner (`DATABASE_URL`, `SUPABASE_URL`).
3. Present a concise yet **explicit Human-Only Checklist** for steps the agent cannot perform. Every item must include its status (**Required now** vs **Optional, fallback active**), target file/placeholder (or self-service CLI command), exact official dashboard click path (or CLI command), common gotchas (such as full Session Pooler host region, URL-encoded DB password, sandbox vs live keys, or webhook setup), official documentation link, and truthful per-item verification followed by **one** closing completion signal at the end of the checklist:
   - Click **Authenticate** once in Antigravity (**Customizations -> Installed -> MCP Servers** in Antigravity App, or **Additional Options (`...`) -> MCP Servers** in Antigravity IDE) for any newly added MCP servers.
   - Take a database backup/snapshot of staging and production before applying additive migrations.
   - Verify Supabase Auth settings (`Authentication -> Sign In / Providers` and `Authentication -> URL Configuration`): always read the repo's actual local web port from `apps/web/vite.config.ts` / `WEB_ORIGIN` (default `http://localhost:3760`, never assume `:5173`), and specify exact **Site URL** and **Redirect URLs** (must include `{WEB_ORIGIN}/api/auth/callback` plus `http://localhost:<port>/**` and preview/production callback domains) alongside `enable_signup`. For staging UAT, note that Supabase's built-in mailer is capped at 2 emails/hour (`429 over_email_send_rate_limit`): disable **Confirm email** in staging (`Authentication -> Sign In / Providers -> Email`) and test with valid DNS email domains to avoid `email_address_invalid`.
   - **Recommended fast path:** If `scripts/setup-infra.mjs` is present in the migrated repo, instruct the user to run `<pm> run setup:cloudflare` (if Wrangler auth / multi-account profile is not yet configured for the repo) followed by `<pm> run setup:staging` in their own terminal to populate local env files (`apps/web/.env.local`, `apps/api/.dev.vars`, `apps/api/.env.local`), create/reuse Cloudflare Hyperdrive and patch `apps/api/wrangler.jsonc`, and optionally create R2 buckets, plus an opt-in push of staging Worker runtime secrets and GitHub Actions staging secrets and variables (`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_PUBLISHABLE_KEY`, `STAGING_MIGRATE_DATABASE_URL`) when `gh` is authenticated, all without pasting secrets in chat. `setup:staging` writes Supabase keys only to `apps/api/.dev.vars` (`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`) and strips legacy `VITE_`-prefixed Supabase vars from `apps/web/.env.local`. For CI/CD, use an **Account API Token** (`Manage Account -> Account API Tokens -> Create Token`, template _Edit Cloudflare Workers_) for `CLOUDFLARE_API_TOKEN`, never a User API Token, then verify with `<pm> run setup:check`. Otherwise fall back to the manual dashboard/CLI steps in `docs/ENVIRONMENT_SETUP.md`.
   - **Docs-First Third-Party Integration Protocol:** Before writing code or setup steps for any external service, check its current official documentation (auth scheme, sandbox vs production split, webhooks, and Cloudflare Workers `workerd` compatibility), wrap it behind a service interface with a safe dry-run/console fallback, declare its env keys in `.env.example` first (`KEY=` required, `# KEY=` optional), and instruct the user to add secrets to `apps/api/.dev.vars` **after** running `setup:staging` (Supabase keys stay in `apps/api/.dev.vars` / API Worker secrets, never in `apps/web` or Vite client env).

## Phase 3: Migration Breakdown (`/strategy-handoff-breakdown`)

Break the approved migration plan into atomic, wave-ordered task files with disjoint file ownership, freezing shared DTOs and Zod contracts in Wave 1 before API and Web parallel waves depend on them. The wave layout below is illustrative only, so adapt it to the audit's findings:

- **Wave 1: Workspace & Tooling:** align package manager, `oxlint`, `prettier`, `scripts/lint-tailwind.mjs`, `packages/shared` (`zod/v4-mini`, subpath exports, frozen DTOs), and `.agents/rules/project-context.md`.
- **Wave 2: Additive Database & Storage:** write idempotent additive SQL migrations (RLS, `audit_logs`, profile/avatar columns if missing), register them in Drizzle `_journal.json`, and wire Cloudflare R2 + lossy WebP compression.
- **Wave 3: API, Auth & Query Efficiency:** refactor to modular Drizzle repositories (`db.query.*`), ES256 JWKS on the API + API-owned auth BFF `HttpOnly` `/api/auth/*` session (`SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` only in `apps/api/.dev.vars`, web only forwards cookies via the `/api/*` Service Binding; zero `VITE_`-prefixed Supabase vars, no `service_role`), explicit 2-path Owner/Member onboarding without silent `GET /me` auto-provision, server-side pagination, `/summary` endpoints, and tab-scoped fetching.
- **Wave 4: Frontend UI, Zero CLS & Responsiveness:** adopt reusable UI primitives, layout-matched skeletons, `Dynamic Island` page loader, sticky portal dialogs, bottom-center toasts, and responsive Desktop/Tablet/Mobile layouts (`14px` text floor).
- **Wave 5: CI/CD & Feature Parity:** wire `ci.yml`, `preview.yml`, `deploy-staging.yml`, `deploy.yml`, and full regression tests.
- **GitHub Repo, Issues, & Commit Gate:** Once all handoff files pass the Cross-Task Conflict & Semantic Audit, follow `/strategy-handoff-breakdown` Step 6 without redundant branch prompts: when `origin` and `gh` are ready on `staging`, immediately commit & push `docs/handoff/...` (using per-process `GH_TOKEN`, never `gh auth switch`), create GitHub Issues (`gh issue create`), and recommend `/swarm` in an **isolated git worktree on a new feature branch** branched from `staging`; only ask the user when `origin` or `gh` is missing or target branch differs from `staging` (commit locally and instruct `<pm> run setup:github`, or manual `gh auth login` + SSH `origin`).

## Phase 4: Parallel Execution & Parity Verification (`/swarm`)

1. Execute waves in parallel inside an **isolated git worktree + migration feature branch** branched from `staging` (after the handoff docs have been committed and pushed).
2. Run the full quality gate after each major wave and at completion, including verifying `db:migrate` against a fresh empty database so additive migrations, enum DDL, and RLS helpers apply cleanly from scratch: `format:check`, `lint`, `lint:tw`, `lint:docs`, `typecheck`, `test`, `build`.
3. Verify in a live browser against staging across Desktop, Tablet, and Mobile viewports:
   - **Pre-flight API/DB readiness first:** Run `<pm> run setup:check` and verify `GET http://localhost:<port>/api/auth/session` through the local web origin (reading `<port>` from `apps/web/vite.config.ts` / `WEB_ORIGIN`), along with API health and DB connectivity from the terminal, before opening a browser so the browser never sits idle while debugging env, proxy, or DB issues.
   - **Feature Parity Checklist (built-in `browser` subagent by default):** Confirm every existing route, RBAC rule, and CRUD flow through real UI interactions (clicks/forms, not `evaluate_script(fetch)` substitutes) across viewports, verifying fresh post-mutation UI state with zero stale cache fallbacks, then clean up test records.
   - **Performance & Accessibility (`chrome-devtools` MCP):** Verify 0 console/HTTP errors, Core Web Vitals (`TTFB`, `FCP`, `LCP`, `CLS`, `INP`), and `lighthouse_audit` / WCAG accessibility.

## Phase 5: Cutover & Human-Only Gate #2

1. Merge the migration branch -> `staging`, open a Pull Request `staging` -> `main`, wait for all CI checks to pass, and merge to `main`.
2. Present the final **Human-Only Production Cutover Checklist**:
   - Apply additive production migrations via `supabase-*-prod` MCP (after verifying staging parity).
   - Run `<pm> run setup:prod` in your own terminal (or configure manually) to push production Worker runtime secrets and GitHub Repository Secrets (`CLOUDFLARE_API_TOKEN` as an **Account API Token**, `CLOUDFLARE_ACCOUNT_ID`, `PROD_SUPABASE_URL`, `PROD_SUPABASE_PUBLISHABLE_KEY`, `PROD_MIGRATE_DATABASE_URL`) via `stdin` (never Vite client env), and verify Hyperdrive binding, R2 bucket, and custom domain/DNS routing.
   - Configure **Custom SMTP** and re-enable **Confirm email** in Supabase Auth (`Authentication -> Sign In / Providers -> Email` and `Project Settings -> Authentication -> SMTP Settings`) before production cutover so production signups and password resets are not capped at the 2 emails/hour built-in mailer limit.
   - Run a post-cutover smoke check on production login and critical workflows.
