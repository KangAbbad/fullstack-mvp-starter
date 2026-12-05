# fullstack-mvp

App-agnostic fullstack MVP starter built on **React 19 + TanStack Start + Hono + Drizzle ORM + Cloudflare Workers (Hyperdrive + R2) + Supabase (Auth & PostgreSQL) + Tailwind CSS v4 + shadcn/ui**, paired with the [fullstack-mvp-kit](https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin) Antigravity Plugin (rules, skills, `tactile-design`, and deterministic safety hooks).

Suitable for any fullstack web application: SaaS products, marketplaces, public portals, internal tools, or admin dashboards.

> **Note:** The `fullstack-mvp-kit` Antigravity plugin is developed in [`plugin/`](./plugin) inside this monorepo (see [`plugin/README.md`](./plugin/README.md)).

## Quick Start

### Step 0 (Automatic): Required Antigravity Plugins

When scaffolding, the CLI automatically ensures the required Antigravity plugins — **`fullstack-mvp-kit`** (including `tactile-design`) and **`antislop`** — are installed in `~/.gemini/config/plugins/`.

You can also install or update them explicitly (`plugin/` + `antislop` → `~/.gemini/config/plugins/`):

```bash
bunx github:KangAbbad/fullstack-mvp install-plugin
bunx github:KangAbbad/fullstack-mvp update-plugin --check --all
bunx github:KangAbbad/fullstack-mvp update-plugin --all
```

Manual `agy` fallback for Antigravity:

```bash
agy plugin install https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin
agy plugin install https://github.com/miqdadbadjuber/anti-slop
```

### Step 1 (Optional): Create a Custom `shadcn/ui` Preset

If you want a custom color palette, font, or radius, visit [ui.shadcn.com/create](https://ui.shadcn.com/create), customize your theme, and copy the preset code (`--preset <CODE>`). If you skip this step, the starter uses the built-in default preset **`b3Z4MR346a`**.

### Step 2: Scaffold a New Project

Pick your preferred package manager:

```bash
# Bun (recommended)
bunx github:KangAbbad/fullstack-mvp my-app

# pnpm
pnpm dlx github:KangAbbad/fullstack-mvp my-app

# npm
npx github:KangAbbad/fullstack-mvp my-app
```

_(For private GitHub repositories, use `git+ssh://git@github.com/KangAbbad/fullstack-mvp.git` instead of `github:...`.)_

The CLI automatically detects your package manager from the invoking command (`bunx` → `bun`, `pnpm dlx` → `pnpm`, `npx` → `npm`) and guides you through optional customization (`shadcn/ui` preset, Supabase Staging/Production `project_ref`, and global Antigravity MCP registration).

#### CLI Options & Flags

| Flag              | Values / Alias                     | Default       | Purpose                                                                                               |
| :---------------- | :--------------------------------- | :------------ | :---------------------------------------------------------------------------------------------------- |
| `--pm`            | `bun` \| `pnpm` \| `npm`           | Auto-detected | Force a specific package manager (`--pm bun` or `--pm=bun`)                                           |
| `--locale`        | `id` \| `en`                       | `id`          | Set initial `APP_LOCALE` / `APP_TIMEZONE` (`id` → `id-ID` / `Asia/Jakarta`, `en` → `en-US` / `UTC`)   |
| `--type`          | `dashboard` \| `saas` \| `minimal` | `dashboard`   | Record starter archetype in `.agents/rules/project-context.md` and the initial `mvp-bootstrap` prompt |
| `--yes`           | `-y`                               | `false`       | Non-interactive mode (accept defaults without prompting)                                              |
| `--no-global-mcp` | -                                  | `false`       | Skip registering project MCP servers into `~/.gemini/config/mcp_config.json`                          |
| `--help`          | `-h`                               | `false`       | Print CLI usage and options                                                                           |

Examples:

```bash
# Non-interactive English SaaS scaffold without modifying global MCP config
bunx github:KangAbbad/fullstack-mvp my-saas --locale en --type saas --yes --no-global-mcp

# Inspect all CLI options
bunx github:KangAbbad/fullstack-mvp --help

# Check or update installed plugins from GitHub
bunx github:KangAbbad/fullstack-mvp update-plugin --check --all
bunx github:KangAbbad/fullstack-mvp update-plugin --all

# Sync infrastructure files into an existing downstream project
bunx github:KangAbbad/fullstack-mvp sync-infra ../my-app --dry-run
bunx github:KangAbbad/fullstack-mvp sync-infra ../my-app
```

#### Syncing Infrastructure in Existing Projects (`sync-infra`)

Downstream projects scaffolded from an older version of `fullstack-mvp` can refresh their setup/lint scripts, git hooks, and CI/CD workflows without touching domain code:

- **Synced files:** `scripts/setup-*.mjs`, `scripts/lint-*.mjs`, `.githooks/pre-commit`, `.github/workflows/*.yml`
- **Preserved:** Project slug, package manager (`bun` / `pnpm` / `npm`), `apps/`, `packages/`, `supabase/`, `.env*`, and any infra file containing `fullstack-mvp:keep`
- **Preview first:** Pass `--dry-run` to inspect diffs before writing changes

For CI or scripted runs, you can also pass `SHADCN_PRESET`, `SUPABASE_STG_REF`, `SUPABASE_PROD_REF`, `STARTER_PM`, or `STARTER_NON_INTERACTIVE=1`.

### Step 3: Connect MCP & Start Building in Antigravity

1. Open the generated folder in **Antigravity**.
2. Authenticate the project's MCP servers once (`cloudflare-<app>` and `supabase-<app>-*`):
   - **Antigravity App:** Open **Customizations → Installed → MCP Servers** and click **Authenticate**.
   - **Antigravity IDE:** Open **Additional Options (`...`) → MCP Servers → Manage MCP Servers**.
3. Paste the starter prompt printed at the end of the CLI and describe your app idea. The bundled `mvp-bootstrap` skill will adapt the routing/layout to your app type, then guide brainstorming, `/strategy-handoff-breakdown`, `/swarm` execution, live staging verification, and production release.

### Step 4: Configure Environment & Run Locally

Inside the generated project folder (`my-app/`), run the built-in setup and dev commands (see [`template/README.md`](./template/README.md) and [`template/docs/ENVIRONMENT_SETUP.md`](./template/docs/ENVIRONMENT_SETUP.md)). Server-side BFF auth secrets (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `APP_LOCALE`) live in `apps/web/.dev.vars` (never prefixed with `VITE_`) and are populated by `setup:staging`:

```bash
cd my-app
bun run setup:staging   # Recommended: local + remote staging
bun run setup:check     # Verify local config
bun run dev             # Web (:3760) + API (:3761)
```

For offline Docker development, run `supabase start && bun run db:migrate && bun run dev`. To run browser smoke E2E tests, install Chromium once (`bunx playwright install chromium`) and run `bun run test:e2e`.

## Included Modules (Batteries-Included)

- **Multi-Tenant Organizations & RBAC (`owner`, `admin`, `viewer`)** with PostgreSQL Row-Level Security
- **Authentication & SSR Bridge:** `/login`, `/signup`, `/forgot-password`, and `/reset-password` backed by Supabase Auth (`ES256` JWKS) + `HttpOnly` cookie session bridge + non-blocking SSR prefetch
- **User Management (`/settings/users`):** Owner-only full CRUD via atomic PostgreSQL transactions (no `service_role` key)
- **User Profile & Avatars (`/profile`):** 15 WebP preset avatars (random default on signup) + custom R2 avatar upload + password change
- **Activity / Audit Log (`/settings/audit-logs`):** Owner-only paginated actor tracking for create/update/delete mutations
- **API Hardening & Patterns:** `secureHeaders()`, `requestId()`, structured JSON logging, optional Cloudflare rate limiting, `/health/ready` DB readiness check, transactional `Mailer` (Resend + console fallback), and Cloudflare Cron `scheduled()` entry point
- **Cloudflare R2 Storage + Lossy WebP Compression:** Client-side and server-side WebP compression (2 MB limit, 3 files per record)
- **Flexible UI Primitives & Zero CLS:** Tactile bevel `Button`, portal `Dialog` with sticky header/footer, `Select` / `Combobox` / `Popover`, `CurrencyInput`, `DatePicker` / `DateRangePicker`, `Attachment` with states, `TablePaginationFooter`, `Dynamic Island` page loader, lazy-loaded Apache ECharts, global `errorComponent` + Legend State `Toaster`, centralized locale/timezone config, and layout-matched skeletons
- **Built-In Governance & QA:** Lightweight ADR system (`docs/adr/`), CI/CD staging auto-deploy + DB migration guard, and Playwright smoke E2E suite (`test:e2e`)

## Architecture

```mermaid
flowchart LR
  Browser["Browser (React 19)"] -->|"SSR + HttpOnly Cookie"| Web["TanStack Start SSR / Cookie Bridge"]
  Browser -->|"Bearer JWT + API calls"| Api["Hono API Worker"]
  Web -->|"Forwarded Cookie / Session"| Api
  Api -->|"ES256 JWKS Verify"| Auth["Supabase Auth"]
  Api -->|"Pooled SQL (Drizzle)"| Hyperdrive["Cloudflare Hyperdrive"]
  Hyperdrive -->|"Session Pooler :5432"| Pg["Supabase Postgres (RLS)"]
  Api -->|"Private WebP Objects"| R2["Cloudflare R2"]
```

For runtime details, ADR links, and common local/staging fixes, see [`template/docs/ARCHITECTURE.md`](./template/docs/ARCHITECTURE.md) and [`template/docs/TROUBLESHOOTING.md`](./template/docs/TROUBLESHOOTING.md).
