#!/usr/bin/env node

import { execSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const TEMPLATE_DIR = resolve(__dirname, '../template')
const PLUGIN_DIR = resolve(__dirname, '../plugin')
const SYNC_KEEP_MARKER = 'fullstack-mvp:keep'
const DEFAULT_SHADCN_PRESET = 'b3Z4MR346a'
const REQUIRED_PLUGINS = [
  {
    name: 'fullstack-mvp-kit',
    label: 'fullstack-mvp-kit (includes tactile-design)',
    remoteUrl: 'https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin',
    remoteManifestUrl:
      process.env.STARTER_PLUGIN_MANIFEST_URL ||
      'https://raw.githubusercontent.com/KangAbbad/fullstack-mvp/main/plugin/plugin.json',
    localDir: PLUGIN_DIR,
  },
  {
    name: 'antislop',
    label: 'antislop',
    remoteUrl: 'https://github.com/miqdadbadjuber/anti-slop',
    remoteManifestUrl:
      process.env.STARTER_ANTISLOP_MANIFEST_URL ||
      'https://raw.githubusercontent.com/miqdadbadjuber/anti-slop/main/.claude-plugin/plugin.json',
  },
]

const USE_COLOR = Boolean(process.stdout.isTTY && !process.env.NO_COLOR)
const ansi = (code, text) => (USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text)
const c = {
  bold: (t) => ansi('1', t),
  dim: (t) => ansi('2', t),
  red: (t) => ansi('31', t),
  green: (t) => ansi('32', t),
  yellow: (t) => ansi('33', t),
  cyan: (t) => ansi('36', t),
  boldYellow: (t) => ansi('1;33', t),
  boldCyan: (t) => ansi('1;36', t),
}

function printBox(lines) {
  const innerWidth = Math.max(68, ...lines.map((l) => l.length))
  const top = c.dim(`┌${'─'.repeat(innerWidth + 2)}┐`)
  const bottom = c.dim(`└${'─'.repeat(innerWidth + 2)}┘`)
  console.log(top)
  for (const line of lines) {
    console.log(`${c.dim('│')} ${line.padEnd(innerWidth)} ${c.dim('│')}`)
  }
  console.log(bottom)
}

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.jsonc',
  '.md',
  '.yml',
  '.yaml',
  '.toml',
  '.css',
  '.html',
  '.sql',
  '.svg',
  '.example',
  '.gitignore',
  '.editorconfig',
  '.prettierignore',
])

const VALID_PMS = new Set(['bun', 'pnpm', 'npm'])
const VALID_LOCALES = new Set(['id', 'en'])
const VALID_TYPES = new Set(['dashboard', 'saas', 'minimal'])
const LOCALE_PRESETS = {
  id: { appLocale: 'id-ID', appTimezone: 'Asia/Jakarta' },
  en: { appLocale: 'en-US', appTimezone: 'UTC' },
}

function printHelp() {
  console.log(`
${c.boldCyan('fullstack-mvp')} — App-agnostic fullstack MVP scaffolder

${c.bold('Usage:')}
  bunx github:KangAbbad/fullstack-mvp [project-dir] [options]
  pnpm dlx github:KangAbbad/fullstack-mvp [project-dir] [options]
  npx github:KangAbbad/fullstack-mvp [project-dir] [options]
  bunx github:KangAbbad/fullstack-mvp install-plugin [options]
  bunx github:KangAbbad/fullstack-mvp update-plugin [options]
  bunx github:KangAbbad/fullstack-mvp sync-infra [target-dir] [--dry-run]

${c.bold('Options:')}
  --pm <bun|pnpm|npm>             Override package manager detection (default: auto-detected)
  --locale <id|en>                Set initial APP_LOCALE / APP_TIMEZONE (default: id -> id-ID / Asia/Jakarta)
  --type <dashboard|saas|minimal> Set starter archetype context (default: dashboard)
  -y, --yes                       Non-interactive mode (accept defaults without prompting)
  --no-global-mcp                 Skip registering project MCP servers in ~/.gemini/config/mcp_config.json
  -h, --help                      Show this help message and exit

${c.bold('Plugin Subcommands:')}
  install-plugin | update-plugin (alias: plugin update)
                                  Install/update Antigravity plugin/ + antislop in ~/.gemini/config/plugins/
    --check                       Check installed vs latest GitHub version without modifying files
    --all                         Also check/update companion antislop plugin
    --force                       Reinstall even if installed version matches or exceeds remote
    --ref <tag|branch>            Install fullstack-mvp-kit from a specific GitHub tag or branch

${c.bold('Infra Sync Subcommand:')}
  sync-infra [target-dir]         Refresh scripts/setup-*.mjs, scripts/lint-*.mjs, .githooks/pre-commit and
                                  .github/workflows/*.yml in an existing project from the bundled template,
                                  preserving slug and package manager (apps/ and packages/ are never touched).
    --dry-run                     Show a diff preview without writing files
    Files containing the marker "${SYNC_KEEP_MARKER}" are skipped.

${c.bold('Examples:')}
  bunx github:KangAbbad/fullstack-mvp my-app
  bunx github:KangAbbad/fullstack-mvp my-app --locale en --type saas
  bunx github:KangAbbad/fullstack-mvp my-app --yes --no-global-mcp --pm bun
  bunx github:KangAbbad/fullstack-mvp install-plugin
  bunx github:KangAbbad/fullstack-mvp update-plugin
  bunx github:KangAbbad/fullstack-mvp update-plugin --check --all
  bunx github:KangAbbad/fullstack-mvp update-plugin --ref v0.1.10-beta.2
  bunx github:KangAbbad/fullstack-mvp sync-infra ../my-app --dry-run
`)
}

function isValidGitRef(ref) {
  if (!ref || typeof ref !== 'string') return false
  if (!/^[A-Za-z0-9._/-]+$/.test(ref)) return false
  if (ref.includes('..') || ref.startsWith('/') || ref.endsWith('/')) return false
  return true
}

function parseCliArgs(argv) {
  if (argv[0] === 'sync-infra') {
    let dir = ''
    let dryRun = false
    let helpFlag = false
    for (const arg of argv.slice(1)) {
      if (arg === '--help' || arg === '-h') helpFlag = true
      else if (arg === '--dry-run') dryRun = true
      else if (arg.startsWith('-')) {
        console.error(c.red(`Error: Unknown option "${arg}" for sync-infra.`))
        process.exit(1)
      } else if (!dir) dir = arg.trim()
    }
    return { command: 'sync-infra', dir, dryRun, helpFlag }
  }

  const isInstallPlugin =
    argv[0] === 'install-plugin' || (argv[0] === 'plugin' && argv[1] === 'install')
  const isUpdatePlugin =
    argv[0] === 'update-plugin' || (argv[0] === 'plugin' && argv[1] === 'update')

  if (isUpdatePlugin || isInstallPlugin) {
    const subArgv =
      argv[0] === 'install-plugin' || argv[0] === 'update-plugin' ? argv.slice(1) : argv.slice(2)
    const cmdName = isInstallPlugin ? 'install-plugin' : 'update-plugin'
    let checkOnly = false
    let includeAll = false
    let force = false
    let ref = ''
    let helpFlag = false

    for (let i = 0; i < subArgv.length; i++) {
      const arg = subArgv[i]
      if (arg === '--help' || arg === '-h') {
        helpFlag = true
      } else if (arg === '--check') {
        checkOnly = true
      } else if (arg === '--all') {
        includeAll = true
      } else if (arg === '--force') {
        force = true
      } else if (arg === '--ref') {
        const next = subArgv[++i]
        if (!next || next.startsWith('-')) {
          console.error(c.red('Error: Missing value for --ref.'))
          process.exit(1)
        }
        ref = next.trim()
      } else if (arg.startsWith('--ref=')) {
        ref = arg.slice('--ref='.length).trim()
      } else if (arg.startsWith('-')) {
        console.error(c.red(`Error: Unknown option "${arg}" for ${cmdName}.`))
        process.exit(1)
      }
    }

    if (ref && !isValidGitRef(ref)) {
      console.error(c.red(`Error: Invalid Git ref "${ref}".`))
      process.exit(1)
    }

    return {
      command: cmdName,
      installOnly: isInstallPlugin,
      checkOnly,
      includeAll,
      force,
      ref,
      helpFlag,
    }
  }

  let argDir = ''
  let pmFlag = ''
  let localeFlag = ''
  let typeFlag = ''
  let nonInteractiveFlag = false
  let noGlobalMcp = false
  let helpFlag = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      helpFlag = true
    } else if (arg === '--yes' || arg === '-y') {
      nonInteractiveFlag = true
    } else if (arg === '--no-global-mcp') {
      noGlobalMcp = true
    } else if (arg === '--pm') {
      pmFlag = (argv[++i] ?? '').trim().toLowerCase()
    } else if (arg.startsWith('--pm=')) {
      pmFlag = arg.slice('--pm='.length).trim().toLowerCase()
    } else if (arg === '--locale') {
      const next = argv[++i]
      if (!next || next.startsWith('-')) {
        console.error(c.red('Error: Missing value for --locale. Use id or en.'))
        process.exit(1)
      }
      localeFlag = next.trim().toLowerCase()
    } else if (arg.startsWith('--locale=')) {
      localeFlag = arg.slice('--locale='.length).trim().toLowerCase()
    } else if (arg === '--type') {
      const next = argv[++i]
      if (!next || next.startsWith('-')) {
        console.error(c.red('Error: Missing value for --type. Use dashboard, saas, or minimal.'))
        process.exit(1)
      }
      typeFlag = next.trim().toLowerCase()
    } else if (arg.startsWith('--type=')) {
      typeFlag = arg.slice('--type='.length).trim().toLowerCase()
    } else if (!arg.startsWith('-') && !argDir) {
      argDir = arg.trim()
    }
  }

  const locale = localeFlag || 'id'
  if (!VALID_LOCALES.has(locale)) {
    console.error(c.red(`Error: Unsupported locale "${locale}". Use id or en.`))
    process.exit(1)
  }

  const starterType = typeFlag || 'dashboard'
  if (!VALID_TYPES.has(starterType)) {
    console.error(
      c.red(`Error: Unsupported starter type "${starterType}". Use dashboard, saas, or minimal.`),
    )
    process.exit(1)
  }

  return {
    command: 'scaffold',
    argDir,
    pmFlag,
    locale,
    starterType,
    nonInteractiveFlag,
    noGlobalMcp,
    helpFlag,
  }
}

function detectPackageManager(pmFlag) {
  if (pmFlag) {
    if (!VALID_PMS.has(pmFlag)) {
      console.error(c.red(`Error: Unsupported package manager "${pmFlag}". Use bun, pnpm, or npm.`))
      process.exit(1)
    }
    return pmFlag
  }
  const envPm = process.env.STARTER_PM?.trim().toLowerCase()
  if (envPm && VALID_PMS.has(envPm)) {
    return envPm
  }
  const ua = process.env.npm_config_user_agent ?? ''
  if (ua.startsWith('pnpm/')) return 'pnpm'
  if (ua.startsWith('bun/')) return 'bun'
  if (ua.startsWith('npm/')) return 'npm'
  if (process.versions?.bun) return 'bun'
  return 'bun'
}

function toSlug(input) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
}

function toTitleCase(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function isTextFile(filePath) {
  const base = basename(filePath)
  if (
    base === '.env.example' ||
    base === '.gitignore' ||
    base === '.editorconfig' ||
    base === '.prettierignore' ||
    base === '.node-version'
  ) {
    return true
  }
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx === -1) return false
  return TEXT_EXTENSIONS.has(base.slice(dotIdx).toLowerCase())
}

function walkFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === 'dist' || entry === '.wrangler') {
      continue
    }
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      results.push(...walkFiles(full))
    } else {
      results.push(full)
    }
  }
  return results
}

function replacePlaceholders(targetDir, replacements) {
  const files = walkFiles(targetDir)
  for (const file of files) {
    if (!isTextFile(file)) continue
    let content = readFileSync(file, 'utf8')
    let changed = false
    for (const [needle, value] of replacements) {
      if (content.includes(needle)) {
        content = content.split(needle).join(value)
        changed = true
      }
    }
    if (changed) {
      writeFileSync(file, content, 'utf8')
    }
  }
}

function configurePackageManager(targetDir, slug, pm) {
  const rootPkgPath = join(targetDir, 'package.json')
  const rootPkg = JSON.parse(readFileSync(rootPkgPath, 'utf8'))
  const baseScripts = { ...(rootPkg.scripts ?? {}) }

  if (pm === 'bun') {
    rootPkg.packageManager = 'bun@1.4.2'
    rootPkg.scripts = {
      ...baseScripts,
      dev: `bun run --parallel --filter '@${slug}/web' --filter '@${slug}/api' dev`,
      'dev:web': `bun run --filter '@${slug}/web' dev`,
      'dev:api': `bun run --filter '@${slug}/api' dev`,
      build: 'bun run --workspaces --if-present build',
      lint: 'oxlint .',
      'lint:fix': 'oxlint --fix .',
      'lint:tw': 'bun scripts/lint-tailwind.mjs',
      'lint:tw:fix': 'bun scripts/lint-tailwind.mjs --fix',
      format: 'prettier --write .',
      'format:check': 'prettier --check .',
      typecheck: 'bun run --workspaces --if-present typecheck',
      test: 'vitest run',
      'db:generate': `bun run --filter '@${slug}/api' db:generate`,
      'db:migrate': `bun run --filter '@${slug}/api' db:migrate`,
      'db:seed': `bun run --filter '@${slug}/api' db:seed`,
    }
  } else if (pm === 'pnpm') {
    delete rootPkg.packageManager
    delete rootPkg.trustedDependencies
    rootPkg.scripts = {
      ...baseScripts,
      dev: `pnpm -r --parallel --filter '@${slug}/web' --filter '@${slug}/api' dev`,
      'dev:web': `pnpm --filter '@${slug}/web' dev`,
      'dev:api': `pnpm --filter '@${slug}/api' dev`,
      build: 'pnpm -r --if-present build',
      lint: 'oxlint .',
      'lint:fix': 'oxlint --fix .',
      'lint:tw': 'node scripts/lint-tailwind.mjs',
      'lint:tw:fix': 'node scripts/lint-tailwind.mjs --fix',
      format: 'prettier --write .',
      'format:check': 'prettier --check .',
      typecheck: 'pnpm -r --if-present typecheck',
      test: 'vitest run',
      'db:generate': `pnpm --filter '@${slug}/api' db:generate`,
      'db:migrate': `pnpm --filter '@${slug}/api' db:migrate`,
      'db:seed': `pnpm --filter '@${slug}/api' db:seed`,
    }
    writeFileSync(
      join(targetDir, 'pnpm-workspace.yaml'),
      "packages:\n  - 'apps/*'\n  - 'packages/*'\n",
      'utf8',
    )
  } else {
    delete rootPkg.packageManager
    delete rootPkg.trustedDependencies
    rootPkg.devDependencies = {
      ...rootPkg.devDependencies,
      concurrently: '^9.1.2',
    }
    rootPkg.scripts = {
      ...baseScripts,
      dev: `concurrently -n web,api "npm run dev -w @${slug}/web" "npm run dev -w @${slug}/api"`,
      'dev:web': `npm run dev -w @${slug}/web`,
      'dev:api': `npm run dev -w @${slug}/api`,
      build: 'npm run build --workspaces --if-present',
      lint: 'oxlint .',
      'lint:fix': 'oxlint --fix .',
      'lint:tw': 'node scripts/lint-tailwind.mjs',
      'lint:tw:fix': 'node scripts/lint-tailwind.mjs --fix',
      format: 'prettier --write .',
      'format:check': 'prettier --check .',
      typecheck: 'npm run typecheck --workspaces --if-present',
      test: 'vitest run',
      'db:generate': `npm run db:generate -w @${slug}/api`,
      'db:migrate': `npm run db:migrate -w @${slug}/api`,
      'db:seed': `npm run db:seed -w @${slug}/api`,
    }
    for (const subPkgPath of [
      join(targetDir, 'apps/api/package.json'),
      join(targetDir, 'apps/web/package.json'),
    ]) {
      const subPkg = JSON.parse(readFileSync(subPkgPath, 'utf8'))
      if (subPkg.dependencies?.[`@${slug}/shared`] === 'workspace:*') {
        subPkg.dependencies[`@${slug}/shared`] = '*'
        writeFileSync(subPkgPath, `${JSON.stringify(subPkg, null, 2)}\n`, 'utf8')
      }
    }
  }

  writeFileSync(rootPkgPath, `${JSON.stringify(rootPkg, null, 2)}\n`, 'utf8')

  sweepPackageScripts(targetDir, pm)

  const workflowsDir = join(targetDir, '.github/workflows')
  if (existsSync(workflowsDir) && pm !== 'bun') {
    for (const file of readdirSync(workflowsDir)) {
      if (!file.endsWith('.yml')) continue
      const wfPath = join(workflowsDir, file)
      writeFileSync(wfPath, rewriteWorkflowForPm(readFileSync(wfPath, 'utf8'), pm), 'utf8')
    }
  }
}

function rewriteBunCommands(text, pm) {
  const runner = pm === 'pnpm' ? 'pnpm exec ' : 'npx '
  const runCmd = pm === 'pnpm' ? 'pnpm run ' : 'npm run '
  const install = pm === 'pnpm' ? 'pnpm install --frozen-lockfile' : 'npm ci'
  return text
    .replace(/\bbun install --frozen-lockfile\b/g, install)
    .replace(/\bbun install\b/g, pm === 'pnpm' ? 'pnpm install' : 'npm install')
    .replace(/\bbun run /g, runCmd)
    .replace(/\bbunx /g, runner)
    .replace(/\bbun (?=scripts\/)/g, 'node ')
}

function rewriteWorkflowForPm(wf, pm) {
  if (pm === 'bun') return wf
  const setupBun =
    /^([ \t]*)- name: Setup Bun\r?\n\1  uses: oven-sh\/setup-bun@[^\r\n]+\r?\n(?:\1  with:\r?\n(?:\1    [^\r\n]*\r?\n)+)?(\r?\n)?/gm
  const replacement =
    pm === 'pnpm'
      ? (_m, indent) =>
          `${indent}- name: Setup pnpm\n${indent}  uses: pnpm/action-setup@v4\n${indent}  with:\n${indent}    version: 10\n\n`
      : () => ''
  let out = wf.replace(setupBun, replacement)
  out = out.replace(
    /^([ \t]*)uses: actions\/setup-node@v\d+\r?\n\1with:\r?\n((?:\1  [^\r\n]*\r?\n)+)/gm,
    (m, indent, body) => {
      if (/^\s*cache:/m.test(body)) return m
      return `${m}${indent}  cache: ${pm}\n`
    },
  )
  out = rewriteBunCommands(out, pm)
  return out
}

function sweepPackageScripts(targetDir, pm) {
  if (pm === 'bun') return
  const pkgPaths = [join(targetDir, 'package.json')]
  for (const group of ['apps', 'packages']) {
    const groupDir = join(targetDir, group)
    if (!existsSync(groupDir)) continue
    for (const entry of readdirSync(groupDir)) {
      const candidate = join(groupDir, entry, 'package.json')
      if (existsSync(candidate)) pkgPaths.push(candidate)
    }
  }
  for (const pkgPath of pkgPaths) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    if (!pkg.scripts) continue
    let changed = false
    for (const [name, cmd] of Object.entries(pkg.scripts)) {
      if (typeof cmd !== 'string' || !/\bbunx?\b/.test(cmd)) continue
      pkg.scripts[name] = rewriteBunCommands(cmd, pm)
      changed = true
    }
    if (changed) writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
  }
}

function appendEnvBlock(filePath, block) {
  if (!existsSync(filePath)) return
  const current = readFileSync(filePath, 'utf8')
  const separator = current.endsWith('\n') ? '\n' : '\n\n'
  writeFileSync(filePath, `${current}${separator}${block.trim()}\n`, 'utf8')
}

function applyEnvValues(filePath, keys, values, header) {
  if (!existsSync(filePath)) return
  let content = readFileSync(filePath, 'utf8')
  const missing = []
  for (const key of keys) {
    const re = new RegExp(`^([ \\t]*#?[ \\t]*)${key}=.*$`, 'gm')
    content = content.replace(re, `$1${key}=${values[key]}`)
    if (!new RegExp(`^[ \\t]*${key}=`, 'm').test(content)) missing.push(key)
  }
  if (missing.length > 0) {
    const sep = content.endsWith('\n') ? '\n' : '\n\n'
    content = `${content}${sep}${[header, ...missing.map((k) => `${k}=${values[k]}`)].join('\n')}\n`
  }
  writeFileSync(filePath, content, 'utf8')
}

function configureStarterPreset(targetDir, locale, starterType) {
  const { appLocale, appTimezone } = LOCALE_PRESETS[locale]

  const header = `# Locale & Timezone (preset: ${locale})`
  const plain = ['APP_LOCALE', 'APP_TIMEZONE']
  const vite = ['VITE_APP_LOCALE', 'VITE_APP_TIMEZONE']
  const values = {
    APP_LOCALE: appLocale,
    APP_TIMEZONE: appTimezone,
    VITE_APP_LOCALE: appLocale,
    VITE_APP_TIMEZONE: appTimezone,
  }
  applyEnvValues(join(targetDir, '.env.example'), [...vite, ...plain], values, header)
  applyEnvValues(join(targetDir, 'apps/web/.env.example'), vite, values, header)
  applyEnvValues(join(targetDir, 'apps/api/.env.example'), plain, values, header)
  applyEnvValues(join(targetDir, 'apps/web/.dev.vars.example'), plain, values, header)

  const projectContextPath = join(targetDir, '.agents/rules/project-context.md')
  if (existsSync(projectContextPath)) {
    const content = readFileSync(projectContextPath, 'utf8')
    const presetLine = `- **Starter preset:** \`type=${starterType}\`, \`locale=${locale}\` (\`${appLocale}\`, \`${appTimezone}\`)`
    const next = content.endsWith('\n')
      ? `${content}${presetLine}\n`
      : `${content}\n${presetLine}\n`
    writeFileSync(projectContextPath, next, 'utf8')
  }

  return { appLocale, appTimezone }
}

function buildMcpServers(slug, stgRef, prodRef) {
  const mcpServers = {
    [`cloudflare-${slug}`]: {
      serverUrl: 'https://mcp.cloudflare.com/mcp',
    },
  }

  if (stgRef) {
    mcpServers[`supabase-${slug}-stg`] = {
      serverUrl: `https://mcp.supabase.com/mcp?project_ref=${stgRef}`,
    }
  }
  if (prodRef) {
    mcpServers[`supabase-${slug}-prod`] = {
      serverUrl: `https://mcp.supabase.com/mcp?project_ref=${prodRef}`,
    }
  }

  return mcpServers
}

function writeRepoMcpTemplate(targetDir, mcpServers) {
  const agentsDir = join(targetDir, '.agents')
  mkdirSync(agentsDir, { recursive: true })
  writeFileSync(
    join(agentsDir, 'mcp_config.example.json'),
    `${JSON.stringify({ mcpServers }, null, 2)}\n`,
    'utf8',
  )
}

function registerGlobalAntigravityMcp(mcpServers) {
  const configDir = join(homedir(), '.gemini', 'config')
  const configPath = join(configDir, 'mcp_config.json')
  mkdirSync(configDir, { recursive: true })

  let existing = { mcpServers: {} }
  if (existsSync(configPath)) {
    try {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed
      }
    } catch {
      return {
        ok: false,
        configPath,
        reason: 'existing ~/.gemini/config/mcp_config.json is not valid JSON',
      }
    }
  }

  if (
    !existing.mcpServers ||
    typeof existing.mcpServers !== 'object' ||
    Array.isArray(existing.mcpServers)
  ) {
    existing.mcpServers = {}
  }

  existing.mcpServers = {
    ...existing.mcpServers,
    ...mcpServers,
  }

  writeFileSync(configPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8')
  return { ok: true, configPath }
}

function parseSemver(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().replace(/^v/i, '')
  const match = trimmed.match(
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/,
  )
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareSemver(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return null

  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1

  const aPre = pa.prerelease
  const bPre = pb.prerelease
  if (aPre.length === 0 && bPre.length === 0) return 0
  if (aPre.length === 0) return 1
  if (bPre.length === 0) return -1

  const len = Math.max(aPre.length, bPre.length)
  for (let i = 0; i < len; i += 1) {
    const ai = aPre[i]
    const bi = bPre[i]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    if (ai === bi) continue

    const aNum = /^\d+$/.test(ai)
    const bNum = /^\d+$/.test(bi)
    if (aNum && bNum) {
      const na = Number(ai)
      const nb = Number(bi)
      return na < nb ? -1 : 1
    }
    if (aNum !== bNum) {
      return aNum ? -1 : 1
    }
    return ai < bi ? -1 : 1
  }

  return 0
}

function isSymlinkPath(targetPath) {
  try {
    return lstatSync(targetPath).isSymbolicLink()
  } catch {
    return false
  }
}

function readPluginVersion(pluginDir) {
  const manifestCandidates = [
    join(pluginDir, '.antigravity-plugin', 'plugin.json'),
    join(pluginDir, 'plugin.json'),
    join(pluginDir, '.claude-plugin', 'plugin.json'),
  ]
  for (const manifestPath of manifestCandidates) {
    if (!existsSync(manifestPath)) continue
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
      const version = typeof parsed?.version === 'string' ? parsed.version.trim() : ''
      if (parseSemver(version)) {
        return version
      }
    } catch {
      // Ignore unreadable or malformed manifest
    }
  }
  return null
}

async function fetchRemotePluginVersion(url, timeoutMs = 4000) {
  if (!url) return null
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const manifest = await res.json()
    const version = typeof manifest?.version === 'string' ? manifest.version.trim() : ''
    return parseSemver(version) ? version : null
  } catch {
    return null
  }
}

function reinstallPluginWithAgy(pluginName, sources, { uninstallFirst = false } = {}) {
  if (uninstallFirst) {
    const uninstallRes = spawnSync('agy', ['plugin', 'uninstall', pluginName], {
      stdio: 'inherit',
    })
    if (uninstallRes.error?.code === 'ENOENT') {
      return { ok: false, agyMissing: true, reason: 'agy CLI not found in PATH' }
    }
    if (uninstallRes.error) {
      return { ok: false, agyMissing: false, reason: uninstallRes.error.message }
    }
    if (uninstallRes.status !== 0) {
      return {
        ok: false,
        agyMissing: false,
        reason: `uninstall exited with status ${uninstallRes.status}`,
      }
    }
  }

  let failureReason = 'install failed'
  for (const source of sources) {
    console.log(
      `${c.cyan('→')} Installing Antigravity plugin ${c.bold(pluginName)} from ${c.dim(source)}...`,
    )
    const res = spawnSync('agy', ['plugin', 'install', source], { stdio: 'inherit' })
    if (res.error?.code === 'ENOENT') {
      return { ok: false, agyMissing: true, reason: 'agy CLI not found in PATH' }
    }
    if (res.error) {
      failureReason = res.error.message
      continue
    }
    if (res.status === 0) {
      return { ok: true, agyMissing: false, source }
    }
    failureReason = `exited with status ${res.status}`
  }

  return { ok: false, agyMissing: false, reason: failureReason }
}

function ensureRequiredAntigravityPlugins() {
  const pluginsDir = join(homedir(), '.gemini', 'config', 'plugins')
  const skipInstall =
    process.env.STARTER_SKIP_PLUGINS === '1' ||
    (process.env.STARTER_SKIP_INSTALL === '1' && process.env.STARTER_FORCE_PLUGIN_INSTALL !== '1')

  const results = []
  let agyMissing = false

  for (const plugin of REQUIRED_PLUGINS) {
    const installPath = join(pluginsDir, plugin.name)
    if (isSymlinkPath(installPath)) {
      const installedVersion = readPluginVersion(installPath)
      results.push({ ...plugin, status: 'symlink', installedVersion })
      continue
    }

    if (existsSync(installPath)) {
      const installedVersion = readPluginVersion(installPath)
      const bundledVersion = plugin.localDir ? readPluginVersion(plugin.localDir) : null

      if (
        installedVersion &&
        bundledVersion &&
        compareSemver(installedVersion, bundledVersion) === -1
      ) {
        if (skipInstall) {
          results.push({
            ...plugin,
            status: 'outdated',
            installedVersion,
            targetVersion: bundledVersion,
            reason: 'skipped via environment flag',
          })
          continue
        }
        if (agyMissing) {
          results.push({
            ...plugin,
            status: 'outdated',
            installedVersion,
            targetVersion: bundledVersion,
            reason: 'agy CLI not found in PATH',
          })
          continue
        }

        const candidates = []
        if (plugin.localDir && existsSync(join(plugin.localDir, 'plugin.json'))) {
          candidates.push(plugin.localDir)
        }
        candidates.push(plugin.remoteUrl)

        console.log(
          `${c.cyan('→')} Updating Antigravity plugin ${c.bold(plugin.name)} (${installedVersion} → ${bundledVersion})...`,
        )
        const res = reinstallPluginWithAgy(plugin.name, candidates, { uninstallFirst: true })
        if (res.agyMissing) {
          agyMissing = true
        }
        if (res.ok) {
          results.push({
            ...plugin,
            status: 'updated',
            previousVersion: installedVersion,
            installedVersion: bundledVersion,
          })
        } else {
          results.push({ ...plugin, status: 'failed', reason: res.reason })
        }
        continue
      }

      results.push({ ...plugin, status: 'present', installedVersion })
      continue
    }

    if (skipInstall) {
      results.push({ ...plugin, status: 'skipped', reason: 'skipped via environment flag' })
      continue
    }

    if (agyMissing) {
      results.push({ ...plugin, status: 'failed', reason: 'agy CLI not found in PATH' })
      continue
    }

    const candidates = []
    if (plugin.localDir && existsSync(join(plugin.localDir, 'plugin.json'))) {
      candidates.push(plugin.localDir)
    }
    candidates.push(plugin.remoteUrl)

    const res = reinstallPluginWithAgy(plugin.name, candidates, { uninstallFirst: false })
    if (res.agyMissing) {
      agyMissing = true
    }
    if (res.ok) {
      const installedVersion = readPluginVersion(installPath)
      results.push({ ...plugin, status: 'installed', installedVersion })
    } else {
      results.push({ ...plugin, status: 'failed', reason: res.reason })
    }
  }

  return results
}

async function runAntigravityPluginCommand({ installOnly, checkOnly, includeAll, force, ref }) {
  const pluginsDir = join(homedir(), '.gemini', 'config', 'plugins')
  const targets = includeAll || installOnly ? REQUIRED_PLUGINS : [REQUIRED_PLUGINS[0]]
  const ok = c.green('✓')
  let hasFailure = false

  for (const plugin of targets) {
    const installPath = join(pluginsDir, plugin.name)
    const isKitWithRef = plugin.name === 'fullstack-mvp-kit' && Boolean(ref)
    const remoteUrl = isKitWithRef
      ? `https://github.com/KangAbbad/fullstack-mvp/tree/${ref}/plugin`
      : plugin.remoteUrl
    const manifestUrl = isKitWithRef
      ? process.env.STARTER_PLUGIN_MANIFEST_URL ||
        `https://raw.githubusercontent.com/KangAbbad/fullstack-mvp/${ref}/plugin/plugin.json`
      : plugin.remoteManifestUrl

    if (isSymlinkPath(installPath)) {
      let target = ''
      try {
        target = readlinkSync(installPath)
      } catch {
        target = 'local directory'
      }
      console.log(
        `${ok} ${c.bold(plugin.name)} is symlinked locally (${c.dim(target)}). Run ${c.cyan('git pull')} in your repo instead.`,
      )
      continue
    }

    const installed = existsSync(installPath)
    const installedVersion = installed ? readPluginVersion(installPath) : null
    const remoteVersion = await fetchRemotePluginVersion(manifestUrl)
    const bundledVersion = !ref && plugin.localDir ? readPluginVersion(plugin.localDir) : null
    const targetVersion = remoteVersion ?? bundledVersion

    if (checkOnly) {
      if (!installed) {
        console.log(
          `${c.yellow('!')} ${c.bold(plugin.name)} is not installed (latest: ${targetVersion ? `v${targetVersion}` : 'unknown'}).`,
        )
        console.log(
          `  Run: ${c.cyan(`bunx github:KangAbbad/fullstack-mvp update-plugin${includeAll ? ' --all' : ''}${ref ? ` --ref ${ref}` : ''}`)}`,
        )
      } else if (!targetVersion) {
        console.log(
          `${c.yellow('!')} ${c.bold(plugin.name)} v${installedVersion ?? 'unknown'} installed, but could not fetch latest version from GitHub.`,
        )
      } else if (installedVersion && compareSemver(installedVersion, targetVersion) === -1) {
        console.log(
          `${c.yellow('!')} ${c.bold(plugin.name)} update available: v${installedVersion} → v${targetVersion}`,
        )
        console.log(
          `  Run: ${c.cyan(`bunx github:KangAbbad/fullstack-mvp update-plugin${includeAll ? ' --all' : ''}${ref ? ` --ref ${ref}` : ''}`)}`,
        )
      } else {
        console.log(
          `${ok} ${c.bold(plugin.name)} is up to date (${installedVersion ? `v${installedVersion}` : 'installed'}).`,
        )
      }
      continue
    }

    if (installed && !force) {
      if (!targetVersion) {
        console.log(
          `${c.yellow('!')} Could not determine latest version for ${c.bold(plugin.name)} (pass ${c.cyan('--force')} to reinstall anyway).`,
        )
        continue
      }
      if (installedVersion && compareSemver(installedVersion, targetVersion) >= 0) {
        console.log(`${ok} ${c.bold(plugin.name)} is already up to date (v${installedVersion}).`)
        continue
      }
    }

    const sources = [remoteUrl]
    const canFallbackLocal =
      !ref &&
      plugin.localDir &&
      existsSync(join(plugin.localDir, 'plugin.json')) &&
      (!installed ||
        force ||
        (installedVersion &&
          bundledVersion &&
          compareSemver(installedVersion, bundledVersion) === -1))
    if (canFallbackLocal) {
      sources.push(plugin.localDir)
    }

    const res = reinstallPluginWithAgy(plugin.name, sources, { uninstallFirst: installed })
    if (res.ok) {
      const updatedVersion = readPluginVersion(installPath) ?? targetVersion
      const versionInfo = updatedVersion ? ` (v${updatedVersion})` : ''
      console.log(`${ok} Updated Antigravity plugin ${c.bold(plugin.name)}${versionInfo}`)
    } else {
      hasFailure = true
      console.error(`${c.red('✗')} Failed to update ${c.bold(plugin.name)}: ${res.reason}`)
      console.error(
        `  Manual fallback: ${c.cyan(
          installed
            ? `agy plugin uninstall ${plugin.name} && agy plugin install ${remoteUrl}`
            : `agy plugin install ${remoteUrl}`,
        )}`,
      )
    }
  }

  return !hasFailure
}

async function runPluginCommand(opts) {
  const ok = await runAntigravityPluginCommand(opts)
  if (!ok) {
    process.exit(1)
  }
}

function detectProjectPm(targetDir, rootPkg) {
  if (typeof rootPkg.packageManager === 'string') {
    if (rootPkg.packageManager.startsWith('bun@')) return 'bun'
    if (rootPkg.packageManager.startsWith('pnpm@')) return 'pnpm'
    if (rootPkg.packageManager.startsWith('npm@')) return 'npm'
  }
  if (
    existsSync(join(targetDir, 'pnpm-workspace.yaml')) ||
    existsSync(join(targetDir, 'pnpm-lock.yaml'))
  ) {
    return 'pnpm'
  }
  if (existsSync(join(targetDir, 'bun.lock')) || existsSync(join(targetDir, 'bun.lockb'))) {
    return 'bun'
  }
  if (existsSync(join(targetDir, 'package-lock.json'))) {
    return 'npm'
  }
  const devScript = typeof rootPkg.scripts?.dev === 'string' ? rootPkg.scripts.dev : ''
  if (devScript.startsWith('pnpm ')) return 'pnpm'
  if (devScript.startsWith('concurrently ') || devScript.includes('npm run ')) return 'npm'
  return 'bun'
}

function collectInfraFiles() {
  const relPaths = []
  const scriptsDir = join(TEMPLATE_DIR, 'scripts')
  if (existsSync(scriptsDir)) {
    for (const file of readdirSync(scriptsDir)) {
      if ((file.startsWith('setup-') || file.startsWith('lint-')) && file.endsWith('.mjs')) {
        relPaths.push(join('scripts', file))
      }
    }
  }
  const preCommit = join(TEMPLATE_DIR, '.githooks', 'pre-commit')
  if (existsSync(preCommit)) {
    relPaths.push(join('.githooks', 'pre-commit'))
  }
  const workflowsDir = join(TEMPLATE_DIR, '.github', 'workflows')
  if (existsSync(workflowsDir)) {
    for (const file of readdirSync(workflowsDir)) {
      if (file.endsWith('.yml')) {
        relPaths.push(join('.github', 'workflows', file))
      }
    }
  }
  return relPaths.sort()
}

function formatLineDiffPreview(oldText, newText, maxLines = 12) {
  const oldLines = oldText.split('\n')
  const newLines = newText.split('\n')
  const out = []
  const limit = Math.max(oldLines.length, newLines.length)
  for (let i = 0; i < limit && out.length < maxLines; i += 1) {
    if (oldLines[i] !== newLines[i]) {
      if (oldLines[i] !== undefined) out.push(`    ${c.red(`- ${oldLines[i]}`)}`)
      if (newLines[i] !== undefined) out.push(`    ${c.green(`+ ${newLines[i]}`)}`)
    }
  }
  if (out.length >= maxLines) {
    out.push(`    ${c.dim('... (truncated)')}`)
  }
  return out
}

function runSyncInfra({ dir, dryRun }) {
  const targetDir = resolve(process.cwd(), dir || '.')
  const rootPkgPath = join(targetDir, 'package.json')
  if (!existsSync(targetDir) || !existsSync(rootPkgPath)) {
    console.error(c.red(`Error: Target directory "${targetDir}" does not contain a package.json.`))
    process.exit(1)
  }

  let rootPkg
  try {
    rootPkg = JSON.parse(readFileSync(rootPkgPath, 'utf8'))
  } catch {
    console.error(c.red(`Error: Could not parse ${rootPkgPath}.`))
    process.exit(1)
  }

  const slug =
    toSlug(typeof rootPkg.name === 'string' ? rootPkg.name : '') || toSlug(basename(targetDir))
  if (!slug) {
    console.error(
      c.red('Error: Could not determine project slug from package.json or directory name.'),
    )
    process.exit(1)
  }
  const projectName = toTitleCase(slug)
  const pm = detectProjectPm(targetDir, rootPkg)
  const replacements = [
    ['starter-app', slug],
    ['starter_app', slug.replaceAll('-', '_')],
    ['__PROJECT_NAME__', projectName],
    ['**PROJECT_NAME**', projectName],
    ['@starter/', `@${slug}/`],
    ['@starter\\/', `@${slug}\\/`],
    ['__PACKAGE_MANAGER__', pm],
  ]

  console.log('')
  console.log(c.boldCyan('fullstack-mvp sync-infra'))
  console.log(
    `${c.cyan('→')} Target: ${c.bold(targetDir)} ${c.dim(`(slug: ${slug}, pm: ${pm}${dryRun ? ', dry-run' : ''})`)}`,
  )
  console.log('')

  const infraFiles = collectInfraFiles()
  const counts = { created: 0, updated: 0, unchanged: 0, skipped: 0 }

  for (const rel of infraFiles) {
    const srcPath = join(TEMPLATE_DIR, rel)
    const destPath = join(targetDir, rel)

    let nextContent = readFileSync(srcPath, 'utf8')
    for (const [needle, value] of replacements) {
      if (nextContent.includes(needle)) {
        nextContent = nextContent.split(needle).join(value)
      }
    }
    if (rel.startsWith(join('.github', 'workflows')) && pm !== 'bun') {
      nextContent = rewriteWorkflowForPm(nextContent, pm)
    }

    const exists = existsSync(destPath)
    const currentContent = exists ? readFileSync(destPath, 'utf8') : ''

    if (exists && currentContent.includes(SYNC_KEEP_MARKER)) {
      counts.skipped += 1
      console.log(`  ${c.yellow('skip')}      ${rel} ${c.dim(`(${SYNC_KEEP_MARKER})`)}`)
      continue
    }

    if (exists && currentContent === nextContent) {
      counts.unchanged += 1
      continue
    }

    if (exists) {
      counts.updated += 1
      console.log(`  ${c.cyan('update')}    ${rel}`)
      if (dryRun) {
        for (const line of formatLineDiffPreview(currentContent, nextContent)) {
          console.log(line)
        }
      }
    } else {
      counts.created += 1
      console.log(`  ${c.green('create')}    ${rel}`)
    }

    if (!dryRun) {
      mkdirSync(dirname(destPath), { recursive: true })
      writeFileSync(destPath, nextContent, 'utf8')
      if (rel === join('.githooks', 'pre-commit')) {
        try {
          chmodSync(destPath, 0o755)
        } catch {
          // Ignore chmod errors on non-POSIX filesystems
        }
      }
    }
  }

  console.log('')
  console.log(
    `${c.green('✓')} Sync ${dryRun ? 'preview' : 'complete'}: ${counts.created} created, ${counts.updated} updated, ${counts.unchanged} unchanged, ${counts.skipped} skipped${dryRun ? ' (dry-run — no files written)' : ''}.`,
  )
  console.log('')
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2))
  if (parsed.helpFlag) {
    printHelp()
    process.exit(0)
  }
  if (parsed.command === 'install-plugin' || parsed.command === 'update-plugin') {
    await runPluginCommand(parsed)
    return
  }
  if (parsed.command === 'sync-infra') {
    runSyncInfra(parsed)
    return
  }

  const { argDir, pmFlag, locale, starterType, nonInteractiveFlag, noGlobalMcp } = parsed
  const nonInteractive =
    nonInteractiveFlag ||
    process.env.CI === 'true' ||
    process.env.CI === '1' ||
    process.env.STARTER_NON_INTERACTIVE === '1'
  const isTTY = !nonInteractive && Boolean(process.stdin.isTTY && process.stdout.isTTY)
  const rl = isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null

  async function ask(question, fallback = '') {
    if (!rl) return fallback
    const answer = (await rl.question(question)).trim()
    return answer || fallback
  }

  try {
    const pm = detectPackageManager(pmFlag)

    const rawTarget = argDir || (await ask(`${c.cyan('?')} Project directory name: `))
    if (!rawTarget) {
      console.error(c.red('Error: Please provide a target directory name.'))
      process.exit(1)
    }

    const targetDir = resolve(process.cwd(), rawTarget)
    const slug = toSlug(basename(targetDir))
    if (!slug) {
      console.error(c.red('Error: Invalid project name.'))
      process.exit(1)
    }
    const projectName = toTitleCase(slug)

    if (existsSync(targetDir) && readdirSync(targetDir).length > 0) {
      console.error(
        c.red(`Error: Target directory "${rawTarget}" already exists and is not empty.`),
      )
      process.exit(1)
    }

    console.log('')
    console.log(c.boldCyan('fullstack-mvp'))
    console.log(
      `${c.cyan('→')} Initializing project ${c.bold(`"${slug}"`)} ${c.dim(`(@${slug}/*, ${pm})`)}`,
    )
    console.log('')

    const preset =
      process.env.SHADCN_PRESET?.trim() ||
      (await ask(
        `${c.cyan('?')} Custom shadcn/ui preset code ${c.dim(`[${DEFAULT_SHADCN_PRESET}]`)}: `,
        DEFAULT_SHADCN_PRESET,
      ))

    const stgRef =
      process.env.SUPABASE_STG_REF?.trim() ||
      (await ask(`${c.cyan('?')} Supabase Staging project_ref ${c.dim('(Enter to skip)')}: `, ''))
    const prodRef =
      process.env.SUPABASE_PROD_REF?.trim() ||
      (await ask(
        `${c.cyan('?')} Supabase Production project_ref ${c.dim('(Enter to skip)')}: `,
        '',
      ))

    const registerGlobalEnv = process.env.STARTER_REGISTER_GLOBAL_MCP?.trim().toLowerCase()
    let shouldRegisterGlobalMcp
    if (
      noGlobalMcp ||
      registerGlobalEnv === '0' ||
      registerGlobalEnv === 'false' ||
      registerGlobalEnv === 'no'
    ) {
      shouldRegisterGlobalMcp = false
    } else if (
      registerGlobalEnv === '1' ||
      registerGlobalEnv === 'true' ||
      registerGlobalEnv === 'yes'
    ) {
      shouldRegisterGlobalMcp = true
    } else if (nonInteractive) {
      shouldRegisterGlobalMcp = false
    } else {
      const ans = (
        await ask(
          `${c.cyan('?')} Register MCP servers to ~/.gemini/config/mcp_config.json (for Antigravity App OAuth UI) ${c.dim('[Y/n]')}: `,
          'y',
        )
      ).toLowerCase()
      shouldRegisterGlobalMcp = ans !== 'n' && ans !== 'no'
    }

    rl?.close()

    mkdirSync(targetDir, { recursive: true })
    cpSync(TEMPLATE_DIR, targetDir, {
      recursive: true,
      filter: (src) => {
        const name = basename(src)
        return (
          name !== 'node_modules' &&
          name !== '.git' &&
          name !== 'dist' &&
          name !== '.wrangler' &&
          name !== 'bun.lock' &&
          name !== 'pnpm-lock.yaml' &&
          name !== 'package-lock.json'
        )
      },
    })

    replacePlaceholders(targetDir, [
      ['starter-app', slug],
      ['starter_app', slug.replaceAll('-', '_')],
      ['starter_access', `${slug.replaceAll('-', '_')}_access`],
      ['starter_refresh', `${slug.replaceAll('-', '_')}_refresh`],
      ['__PROJECT_NAME__', projectName],
      ['**PROJECT_NAME**', projectName],
      ['@starter/', `@${slug}/`],
      ['@starter\\/', `@${slug}\\/`],
      ['__SHADCN_PRESET__', preset],
      ['__PACKAGE_MANAGER__', pm],
      ['__SUPABASE_STG_REF__', stgRef || 'REPLACE_WITH_STG_PROJECT_REF'],
      ['__SUPABASE_PROD_REF__', prodRef || 'REPLACE_WITH_PROD_PROJECT_REF'],
    ])

    configurePackageManager(targetDir, slug, pm)
    const { appLocale, appTimezone } = configureStarterPreset(targetDir, locale, starterType)
    const mcpServers = buildMcpServers(slug, stgRef, prodRef)
    const mcpNames = Object.keys(mcpServers)
    writeRepoMcpTemplate(targetDir, mcpServers)
    const globalMcpResult = shouldRegisterGlobalMcp
      ? registerGlobalAntigravityMcp(mcpServers)
      : null
    const pluginResults = ensureRequiredAntigravityPlugins()

    const ok = c.green('✓')
    console.log('')
    console.log(`${ok} Package manager configured ${c.dim(`(${pm})`)}`)
    console.log(`${ok} Workspace scope renamed ${c.dim(`(@starter/* → @${slug}/*)`)}`)
    console.log(
      `${ok} Cloudflare Workers & R2 placeholders configured ${c.dim(`(${slug}-web, ${slug}-api)`)}`,
    )
    console.log(
      `${ok} Environment templates generated ${c.dim('(.env.example, apps/web/.env.example, apps/api/.env.example)')}`,
    )

    console.log(`${ok} Shadcn preset configured ${c.dim(`(${preset})`)}`)
    console.log(
      `${ok} Starter preset configured ${c.dim(`(type: ${starterType}, locale: ${locale} → ${appLocale} / ${appTimezone})`)}`,
    )
    console.log(
      `${ok} Generated project context rule ${c.dim('(.agents/rules/project-context.md)')}`,
    )
    for (const plugin of pluginResults) {
      if (plugin.status === 'present') {
        const versionSuffix = plugin.installedVersion
          ? ` ${c.dim(`[v${plugin.installedVersion}]`)}`
          : ''
        console.log(
          `${ok} Antigravity plugin detected ${c.dim(`(${plugin.label})`)}${versionSuffix}`,
        )
      } else if (plugin.status === 'symlink') {
        console.log(
          `${ok} Antigravity plugin linked locally ${c.dim(`(${plugin.label} — symlink)`)}`,
        )
      } else if (plugin.status === 'updated') {
        console.log(
          `${ok} Antigravity plugin updated ${c.dim(`(${plugin.label}: v${plugin.previousVersion} → v${plugin.installedVersion})`)}`,
        )
      } else if (plugin.status === 'installed') {
        console.log(`${ok} Antigravity plugin installed ${c.dim(`(${plugin.label})`)}`)
      } else if (plugin.status === 'outdated') {
        console.log(
          `${c.yellow('!')} Antigravity plugin "${plugin.name}" outdated ${c.dim(`(v${plugin.installedVersion} → v${plugin.targetVersion}; ${plugin.reason})`)}`,
        )
      } else if (plugin.status === 'skipped') {
        console.log(
          `${c.yellow('!')} Antigravity plugin "${plugin.name}" skipped ${c.dim('(see Action Required below)')}`,
        )
      } else {
        console.log(
          `${c.yellow('!')} Antigravity plugin "${plugin.name}" not installed ${c.dim(`(${plugin.reason}; see Action Required below)`)}`,
        )
      }
    }
    console.log(`${ok} Generated MCP template ${c.dim('(.agents/mcp_config.example.json)')}`)
    if (globalMcpResult?.ok) {
      console.log(`${ok} Registered MCP servers in ${c.dim('~/.gemini/config/mcp_config.json')}`)
    } else if (globalMcpResult && !globalMcpResult.ok) {
      console.log(
        `${c.yellow('!')} Could not update ~/.gemini/config/mcp_config.json ${c.dim(`(${globalMcpResult.reason})`)}`,
      )
    } else {
      console.log(
        `${c.dim('- Skipped global MCP registration (copy from .agents/mcp_config.example.json into ~/.gemini/config/mcp_config.json)')}`,
      )
    }
    for (const name of mcpNames) {
      console.log(`  ${c.dim('-')} ${name}`)
    }
    if (!stgRef) {
      console.log(
        `  ${c.dim(`- supabase-${slug}-stg (skipped — add project_ref to ~/.gemini/config/mcp_config.json using .agents/mcp_config.example.json, then click Authenticate in Antigravity)`)}`,
      )
    }
    if (!prodRef) {
      console.log(
        `  ${c.dim(`- supabase-${slug}-prod (skipped — add project_ref to ~/.gemini/config/mcp_config.json using .agents/mcp_config.example.json, then click Authenticate in Antigravity)`)}`,
      )
    }

    if (process.env.STARTER_SKIP_INSTALL !== '1') {
      console.log('')
      console.log(`${c.cyan('→')} Installing dependencies with ${c.bold(pm)}...`)
      execSync(`${pm} install`, { cwd: targetDir, stdio: 'inherit' })
      console.log(`${ok} Dependencies installed with ${pm}`)

      if (preset !== DEFAULT_SHADCN_PRESET) {
        const dlx = pm === 'bun' ? 'bunx' : pm === 'pnpm' ? 'pnpm dlx' : 'npx'
        try {
          console.log(`${c.cyan('→')} Applying custom shadcn/ui preset ${c.dim(`(${preset})`)}...`)
          execSync(`${dlx} shadcn@latest apply ${preset} --only theme`, {
            cwd: join(targetDir, 'apps/web'),
            stdio: 'inherit',
          })
          console.log(`${ok} Applied custom shadcn/ui preset ${c.dim(`(${preset})`)}`)
        } catch {
          console.log(
            `${c.yellow('!')} Could not auto-apply shadcn preset "${preset}" now. Run manually:`,
          )
          console.log(
            `  ${c.cyan(`cd ${rawTarget}/apps/web && ${dlx} shadcn@latest apply ${preset} --only theme`)}`,
          )
        }
      }

      try {
        execSync(`${pm} run format`, { cwd: targetDir, stdio: 'ignore' })
        console.log(`${ok} Formatted generated workspace with Prettier`)
      } catch {
        console.log(
          `${c.yellow('!')} Could not auto-format workspace. Run manually: ${c.cyan(`cd ${rawTarget} && ${pm} run format`)}`,
        )
      }
    } else {
      console.log(`${c.dim('- Skipped dependency installation (STARTER_SKIP_INSTALL=1)')}`)
    }

    // Remove legacy setup before the initial commit so it is not tracked.
    const legacySetupPath = join(targetDir, 'scripts/setup.mjs')
    if (existsSync(legacySetupPath)) {
      rmSync(legacySetupPath, { force: true })
    }

    try {
      const git = (args) => execSync(`git ${args}`, { cwd: targetDir, stdio: 'ignore' })
      git('init -b main')
      git('add -A')
      const hasIdentity = spawnSync('git', ['config', 'user.email'], { cwd: targetDir })
        .stdout?.toString()
        .trim()
      const identity = hasIdentity
        ? ''
        : '-c user.name="fullstack-mvp" -c user.email="fullstack-mvp@users.noreply.github.com" '
      git(`${identity}commit --no-verify -q -m "chore: initial scaffold from fullstack-mvp"`)
      git('branch staging')
      git('checkout -q staging')
      console.log(
        `${ok} Initialized git repository ${c.dim('(branches: main, staging; checked out: staging)')}`,
      )
    } catch {
      console.log(`${c.dim('- Skipped git init (git not available or initial commit failed)')}`)
    }

    const legacySetup = join(targetDir, 'scripts/setup.mjs')
    if (existsSync(legacySetup)) {
      rmSync(legacySetup, { force: true })
    }

    const missingPlugins = pluginResults.filter(
      (p) => p.status === 'failed' || p.status === 'skipped' || p.status === 'outdated',
    )
    if (missingPlugins.length > 0) {
      console.log('')
      console.log(c.boldYellow('! Action Required — Install Required Antigravity Plugins (Once)'))
      console.log('Install or update the required companion Antigravity plugins:')
      missingPlugins.forEach((p, idx) => {
        const cmd =
          p.status === 'outdated'
            ? `agy plugin uninstall ${p.name} && agy plugin install ${p.remoteUrl}`
            : `agy plugin install ${p.remoteUrl}`
        console.log(`${idx + 1}. ${c.cyan(cmd)}`)
      })
      console.log(
        `${missingPlugins.length + 1}. Verify plugins are enabled in Antigravity → Customizations → Installed`,
      )
    }

    console.log('')
    console.log(c.boldYellow('! Action Required — MCP OAuth Login'))
    console.log('Before starting your first Antigravity session in this folder:')
    console.log(
      `1. ${c.bold('Antigravity App:')} Sidebar → Customizations → Installed → MCP Servers`,
    )
    console.log(
      `   ${c.dim('Antigravity IDE: Additional Options (...) → MCP Servers → Manage MCP Servers')}`,
    )
    console.log('2. Click "Authenticate" once for:')
    for (const name of mcpNames) {
      console.log(`   ${c.yellow('-')} ${c.bold(name)}`)
    }

    console.log('')
    console.log(c.bold('Next Steps'))
    console.log(`1. ${c.cyan(`cd ${rawTarget}`)}`)
    console.log('2. Open this folder in Antigravity and complete the MCP OAuth login above')
    console.log('3. Paste the starter prompt below to begin:')
    console.log('')

    printBox([
      'Ide aplikasi:',
      '<Tulis deskripsi singkat masalah, pengguna utama, dan fitur inti>',
      `Tipe starter: ${starterType} | Locale: ${locale} (${appLocale}, ${appTimezone})`,
    ])
    console.log('')
  } finally {
    rl?.close()
  }
}

main().catch((err) => {
  console.error(c.red(err instanceof Error ? err.message : String(err)))
  process.exit(1)
})
