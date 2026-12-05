---
name: mvp-bootstrap
description: End-to-end orchestrator for bootstrapping any fullstack web MVP (SaaS, marketplace, portal, internal tool, or dashboard) from fullstack-mvp. Guides discovery, app shell & layout adaptation, ERD/API/RBAC spec, shadcn preset & DESIGN.md, Cloudflare & Supabase infra setup, human-only manual checklists, /strategy-handoff-breakdown, /swarm parallel execution, and production release.
---

# MVP Bootstrap Workflow

Use this skill whenever the user starts a new application from `fullstack-mvp` (for example, illustrative: a message like `"Ide aplikasi: ..."`). Follow the phases strictly in order.

## Explicit Invariants

- NEVER edit code in Phase 1, and NEVER move past a phase gate without explicit user approval (`discuss-before-edit`).
- NEVER ask for, print, or store secrets (DB passwords, tokens, API keys) in chat. Secrets go through the user's own terminal (`setup:*` scripts) or `stdin`.
- NEVER use legacy `anon` JWT keys. Use the Supabase Publishable Key (`sb_publishable_...`).
- NEVER put `VITE_`-prefixed Supabase keys (URL, publishable, or anon) in `apps/web/.env.local` or any Vite client env. Auth is an **API-owned BFF**: `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` live only in `apps/api/.dev.vars` (local) and API Worker secrets (staging/prod), never in `apps/web`. Browser auth uses same-origin `/api/auth/*` (`HttpOnly` cookies), which `apps/web` only forwards (`Cookie` / `Set-Cookie`) through the `/api/*` Service Binding; never bake Supabase keys into the client bundle or import `@supabase/supabase-js` on client paths.
- NEVER use a Cloudflare User API Token for CI/CD. `CLOUDFLARE_API_TOKEN` is an Account API Token.
- NEVER run `gh auth switch` (it mutates `~/.config/gh/hosts.yml` globally across workspaces). Pass a per-process token instead: `GH_TOKEN="$(gh auth token -h github.com -u <owner>)" gh ...`.
- ALWAYS scan `docs/adr/` for the current highest `NNNN` number before assigning any new ADR numbers.
- ALWAYS declare new env keys in `.env.example`, `apps/api/src/env.ts`, and `docs/ENVIRONMENT_SETUP.md` before presenting a Human-Only Checklist.
- ALWAYS format each Human-Only Checklist item with: status label, exact target file or CLI command, exact official dashboard path and docs link, truthful verification, and one closing completion signal for the whole checklist.
- ALWAYS end Phase 1 by recommending `/strategy-handoff-breakdown` once the specification is approved.
- NEVER replace real UI interaction in browser verification with `evaluate_script(fetch(...))`.

## Adaptive Principles

- Choose the app shell, navigation, and device ergonomics from each role's real primary device and the domain, never from the starter's default layout.
- Prefer self-service CLI steps (`setup:*`) over dashboard instructions when the repo provides them. Fall back to `docs/ENVIRONMENT_SETUP.md` otherwise.
- Verify third-party and vendor behavior against official documentation before writing code or setup steps.
- App types, role names, preset codes, ports, viewports, and quoted user replies in this skill are illustrative only. Adapt them to the active project.

## Phase 1: Discovery & Specification (Discuss Only: No Code Edits)

1. Clarify the user's app idea and architectural boundaries (inspect `docs/adr/` first so discovery respects existing starter invariants):
   - Core problem, target users, and primary workflows (MVP scope only).
   - **Primary device & ergonomics per role (evaluate independently from visual theme):** Infer and verify which device each role primarily uses in real life (**mobile-first**, **tablet-first**, or **desktop-first**). Never default blindly to the starter's desktop `sidebar-07` shell for frontline, on-the-go, or public self-service roles. When key roles are mobile-first (such as handheld capture, scanning, or quick-action workflows), propose mobile-first ergonomics (bottom navigation bar, thumb-zone primary CTAs, bottom sheets on phone, 44px+ touch targets, one-handed flows) and reserve sidebar layouts for desktop/back-office roles or wide viewports.
   - **Application type & layout architecture:** Read the starter's selected archetype (`dashboard`, `saas`, or `minimal` from CLI `--type`) in `.agents/rules/project-context.md` as the initial baseline, then confirm the routing and shell structure that fits the domain:
     - `dashboard`: authenticated workspace with sidebar/bottom-nav shell under `_app`.
     - `saas`: public landing `/` + authenticated workspace `/app` + organization onboarding.
     - `minimal`: clean single-column or minimal header shell without a sidebar.
       The included `sidebar-07` layout in `_app` is an optional shell that can be moved to `/app` or `/admin`, paired with a mobile bottom-nav shell, or replaced entirely.
   - Multi-tenant role permissions (`owner`, `admin`, `viewer`, or domain-specific operational roles when justified) and **explicit 2-path Owner/Member onboarding**: keep signup neutral and attach roles to `public.memberships` (`UNIQUE(organization_id, user_id)`) so one account can hold Owner and Member roles across different organizations. Choose and design explicit onboarding (`POST /organizations` for Owners, invitation acceptance for Members, or an invite-only seed for internal tools) so newly signed-up users never hit a dead-end screen. NEVER silently auto-provision a personal workspace on `GET /me`.
   - **Visual direction & `DESIGN.md` (mandatory, ask separately from layout/device architecture):** Confirm whether to keep the starter's active `shadcn/ui` preset (from `.agents/rules/project-context.md`) or apply a new preset from `https://ui.shadcn.com/create` via `shadcn@latest apply <CODE> --only theme`. Always create a concise `DESIGN.md` at the repo root defining the app's brand palette, typography, surface hierarchy, and domain personality so generated UI never inherits another project's visual identity.
2. Produce a concise specification for approval:
   - **Device & Shell Matrix per Role** (primary device, navigation shell, and key mobile/desktop ergonomics per role).
   - **Visual Identity (`DESIGN.md`):** active `shadcn/ui` preset, brand color tokens, and layout/shell feel.
   - **Initial ADRs (`docs/adr/`):** scan `docs/adr/` for the highest existing `NNNN` number first so new ADRs start at `max + 1`, and record any new cross-cutting or hard-to-reverse decisions from discovery (such as tenant isolation boundaries, auth/role extensions, or external service integrations) alongside existing starter ADRs.
   - Domain tables & ERD (extending the baseline `organizations`, `users`, `memberships`, `audit_logs`).
   - REST API endpoints & shared Zod (`zod/v4-mini`) contracts.
   - Public and/or authenticated routes, navigation shell, and key pages/tables (server-side paginated).
3. **Mandatory Closing Recommendation:** Once the user approves the specification, conclude your response by explicitly recommending `/strategy-handoff-breakdown` to split the implementation into conflict-free parallel task files under `docs/handoff/{YYYYMMDD}-{title}/`.

## Phase 2: Infrastructure & Human-Only Gate #1

Before building or running CRUD features against live staging (see `docs/ENVIRONMENT_SETUP.md` for the full SOP):

1. Verify MCP connectivity (`cloudflare-<slug>`, `supabase-<slug>-stg`).
2. **Pre-fill non-secret local env files via MCP:** Use `supabase-<slug>-stg` (`get_project_url` + `get_publishable_keys`) to scaffold `apps/api/.dev.vars` + `apps/api/.env.local` from `apps/api/.env.example` with `SUPABASE_URL` and the **Publishable Key** (`SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`, never legacy `anon` JWT keys, and never `VITE_`-prefixed) filled in for the API (JWKS + auth BFF). Keep `apps/web` free of Supabase keys, including `apps/web/.env.local` (`setup:staging` strips legacy `VITE_`-prefixed Supabase vars automatically).
3. **Env placement matrix (`.dev.vars` vs `.env.local`):**
   - `apps/web`: holds no Supabase secrets; it only forwards `Cookie` / `Set-Cookie` through the `/api/*` Service Binding.
   - `apps/web/.env.local`: Vite client build non-secret vars (`VITE_APP_LOCALE`, optional `VITE_API_URL` fallback). Never place Supabase keys here.
   - `apps/api/.dev.vars`: API Worker runtime and auth BFF (`ENVIRONMENT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, optional `OAUTH_GOOGLE_ENABLED`, `DATABASE_URL`, `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`, `WEB_ORIGIN`, `APP_LOCALE`, and third-party API secrets).
   - `apps/api/.env.local`: Drizzle CLI (`drizzle-kit`, `db:migrate`, `db:seed`) and E2E runner (`DATABASE_URL`, `SUPABASE_URL`).
4. **Prefer self-service local CLI (`setup:staging`) for Human-Only Gate #1:** If `scripts/setup-infra.mjs` exists in the repo, instruct the user to run `<pm> run setup:cloudflare` first if Wrangler auth / multi-account profile is not yet configured for the repo, and then `<pm> run setup:staging` directly in their own terminal so DB passwords and tokens stay masked outside agent chat. It automatically URL-encodes the DB password, writes `apps/web/.env.local`, `apps/api/.dev.vars`, and `apps/api/.env.local`, creates/reuses Cloudflare Hyperdrive and patches `apps/api/wrangler.jsonc`, optionally creates R2 buckets, and runs a non-secret readiness check. When `gh` is authenticated it can also push the staging Worker runtime secrets (to the `env.staging` Workers) and the GitHub Actions staging secrets and variables (`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_PUBLISHABLE_KEY`, `STAGING_MIGRATE_DATABASE_URL`) as an opt-in step. For CI/CD, use an **Account API Token** (`Manage Account -> Account API Tokens -> Create Token`, template _Edit Cloudflare Workers_) for `CLOUDFLARE_API_TOKEN`, never a User API Token. After the user replies `"done"`, run `<pm> run setup:check` (read-only, never prints secrets) to verify readiness.
5. For any remaining dashboard-only steps (or repos without `scripts/setup-infra.mjs`), stop and present a concise yet **explicit Human-Only Checklist** referencing `docs/ENVIRONMENT_SETUP.md`. **Mandatory format for every checklist item** (including third-party messaging, payment, or webhook integrations):
   - **Status label:** explicitly mark each item as **Required now** or **Optional (fallback active)** when local dry-run/console or sandbox mode allows deferring setup.
   - **Sequencing & exact target:** state the exact **target file & placeholder/variable** (or self-service CLI command). Explicitly clarify that `setup:staging` only manages Supabase, Hyperdrive, and R2; third-party secrets must be added manually to `apps/api/.dev.vars` **after** `setup:staging` generates those files, while Supabase keys stay in `apps/api/.dev.vars` / API Worker secrets (never in `apps/web`) and `apps/api/.env.local` is only for Drizzle CLI.
   - **Exact dashboard path & official docs:** state the exact **official dashboard click path** (and official CLI command if available), common gotchas (such as full Session Pooler host region, URL-encoded DB passwords, sandbox vs live keys, device pairing, or domain/webhook verification), and the **official documentation link**.
   - **Accurate per-item verification & single closing signal:** provide a truthful per-item verification check (only cite `<pm> run setup:check` for custom keys if those keys are already declared in `.env.example`), and end the entire checklist with **one** closing instruction (for example, illustrative: _"After completing all required items, reply 'done' so I can run `<pm> run setup:check` and proceed to..."_).
   - Core items to cover:
     - Supabase Staging/Production projects + MCP OAuth (`Customizations -> Installed -> MCP Servers -> Authenticate`).
     - Supabase Auth settings (`Authentication -> Sign In / Providers` to verify `Email` is enabled, and `Authentication -> URL Configuration`): always read the actual local web port from `apps/web/vite.config.ts` / `WEB_ORIGIN` (starter default `http://localhost:3760`, never guess generic Vite `:5173`) and list exact **Site URL** (`http://localhost:<port>` for staging/local, production URL for prod) and **Redirect URLs** (must include same-origin BFF callback `{WEB_ORIGIN}/api/auth/callback`, e.g., `http://localhost:<port>/api/auth/callback`, plus `http://localhost:<port>/**` and staging/production callback URLs) with the official docs link (`https://supabase.com/docs/guides/auth/redirect-urls`). For staging UAT, note that Supabase's built-in mailer is capped at 2 emails/hour (`429 over_email_send_rate_limit`): disable **Confirm email** in staging (`Authentication -> Sign In / Providers -> Email`) and test with valid DNS email domains to avoid `email_address_invalid`.
     - Staging **Session Pooler (`:5432`)** URI + DB password and Cloudflare **Hyperdrive Configuration ID** (automated together via `<pm> run setup:staging`, or manually in `apps/api/.dev.vars`, `apps/api/.env.local`, and `apps/api/wrangler.jsonc`).
     - **Docs-First Third-Party Integration Protocol** (for any project-specific messaging, payment, email, or webhook provider):
       1. Read the provider's current official documentation first (via web search or Context7) before writing integration code or checklist steps: verify auth scheme/headers, sandbox vs production credentials, dashboard prerequisites (device pairing, domain verification, webhook URL & signature verification), and Cloudflare Workers (`workerd`) compatibility (prefer `fetch()` REST APIs or verified edge-compatible SDKs).
       2. Wrap every external provider behind a clean service interface with a safe local/staging fallback (console/dry-run logger or sandbox mode) when credentials are empty.
       3. Declare all new env keys in `apps/api/.env.example` (and `apps/web/.env.example` only for non-secret client build vars), `apps/api/src/env.ts`, and `docs/ENVIRONMENT_SETUP.md` **before** presenting the Human-Only Checklist (uncommented `KEY=` for required keys, commented `# KEY=` for optional keys with fallback).
6. Apply `apps/api/drizzle/0000_baseline.sql` to Staging via `supabase-<slug>-stg` MCP and ensure Cloudflare R2 private upload buckets exist (via `cloudflare-<slug>` MCP or `setup:staging`).

## Phase 3: Task Breakdown (`/strategy-handoff-breakdown`)

1. Break the approved MVP spec into atomic, wave-ordered task files with disjoint file ownership under `docs/handoff/{YYYYMMDD}-{title}/`. Freeze all shared DTOs, Zod schemas, and error codes in Wave 1 (`packages/shared`) before API and Web parallel waves depend on them.
2. **GitHub Repo, Issues, & Commit Gate:** Once all handoff files pass the Cross-Task Conflict & Semantic Audit, follow `/strategy-handoff-breakdown` Step 6 without adding redundant branch prompts:
   - **When `origin` and `gh` are ready on `staging`:** immediately commit `docs/handoff/...`, push `staging` (using per-process `GH_TOKEN` if switching GitHub accounts, never `gh auth switch`), create GitHub Issues (`gh issue create`), and recommend `/swarm` in an **isolated git worktree on a new feature branch** branched from `staging`.
   - **Only when `origin` or `gh` is missing (or target branch differs from `staging`):** ask the user, commit `docs/handoff/...` locally on the confirmed branch, and instruct them to run `<pm> run setup:github` in their own terminal (or follow the manual fallback: `github.com/new` -> `gh auth login` with SSH -> `git remote add origin git@github.com:<owner>/<repo>.git && git push -u origin staging`).

## Phase 4: Parallel Implementation & Live Staging Verification (`/swarm`)

1. Execute waves in parallel inside an **isolated git worktree + feature branch** branched from `staging` (after the handoff docs have been committed and pushed).
2. Enforce all workspace rules: `/code-standard` (`zod/v4-mini`, modular Drizzle repositories with `db.query.*`), `antislop` in `during` mode, `tactile-design` (remapped to the active `shadcn/ui` preset tokens with a `14px` text floor), server-side pagination + `/summary` + tab-scoped fetching, Cloudflare R2 + lossy WebP compression, Zero CLS skeletons, sticky portal dialogs, bottom-center toasts, and dynamic-island page loader.
3. Run the full quality gate, including testing `db:migrate` from scratch against a fresh empty database so migration ordering, enum DDL (`ALTER TYPE ... ADD VALUE`), and RLS helpers never fail on clean environments: `format:check`, `lint`, `lint:tw`, `lint:docs`, `typecheck`, `test`, `build`.
4. Verify in a live browser across Desktop, Tablet, and Mobile viewports, then clean up any manual staging test records:
   - **Pre-flight API/DB readiness first:** Run `<pm> run setup:check` and verify `GET http://localhost:<port>/api/auth/session` through the local web origin (reading `<port>` from `apps/web/vite.config.ts` / `WEB_ORIGIN`), along with local/staging API health and database connectivity from the terminal, before opening any browser so the browser never sits idle while debugging env, proxy, or DB configuration.
   - **Real UI E2E (built-in `browser` subagent by default):** Use the built-in `browser` subagent (`flash` model) to test critical flows through actual UI interactions (clicks, forms, file uploads, navigation) across viewports. Never substitute `evaluate_script(fetch(...))` for UI interaction testing, and verify that post-onboarding/post-mutation views reflect fresh state immediately (no stale cache fallback or `401`/`403`).
   - **Performance & Accessibility (`chrome-devtools` MCP):** Use `chrome-devtools` MCP (External Chrome) specifically for final **Core Web Vitals** traces (`TTFB, FCP, LCP, CLS, INP`), **`lighthouse_audit` / WCAG accessibility** checks, and full network/console error inspection.

## Phase 5: Production Release & Human-Only Gate #2

1. Merge feature branch -> `staging`, open Pull Request `staging` -> `main`, wait for all CI checks to pass, and merge to `main`.
2. Present the final **Human-Only Production Checklist** (full guide in `docs/ENVIRONMENT_SETUP.md`):
   - **Recommended fast path:** Run `<pm> run setup:prod` in your own terminal to push production Cloudflare Worker runtime secrets (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` on the API Worker only; none on web) and GitHub Actions Repository Secrets (`CLOUDFLARE_API_TOKEN` as an **Account API Token** from `Manage Account -> Account API Tokens`, `CLOUDFLARE_ACCOUNT_ID`, `PROD_SUPABASE_URL`, `PROD_SUPABASE_PUBLISHABLE_KEY`, `PROD_MIGRATE_DATABASE_URL`) via `stdin` without exposing secrets in chat or bundling Supabase keys into Vite client builds.
   - For any third-party integration secrets, push production keys via `wrangler --profile <profile> secret put <KEY> --cwd apps/api` and include provider-specific production cutover steps (live keys, domain/DNS verification, production webhook URLs) verified against official documentation.
   - Configure **Custom SMTP** and re-enable **Confirm email** in Supabase Auth (`Authentication -> Sign In / Providers -> Email` and `Project Settings -> Authentication -> SMTP Settings`) before production cutover so production signups and password resets are not capped at the 2 emails/hour built-in mailer limit.
   - Attach custom domains/DNS if not managed via MCP, create the initial production `owner` account in Supabase Auth Dashboard, and verify production login.
