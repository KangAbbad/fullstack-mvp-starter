import assert from 'node:assert/strict'
import { execSync, spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { after, describe, it } from 'node:test'

const ROOT = resolve(import.meta.dirname, '..')
const CLI_PATH = join(ROOT, 'bin', 'cli.mjs')
const tempDirs = []

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('bin/cli.mjs syntax and scaffolding smoke tests', () => {
  after(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('passes Node.js syntax check', () => {
    const res = spawnSync(process.execPath, ['--check', CLI_PATH], { encoding: 'utf8' })
    assert.equal(res.status, 0, res.stderr)
  })

  it('scaffolds a clean bun project with F-S-M ports, lean .agents/, and git staging branch', () => {
    const work = makeTempDir('fms-bun-')
    const targetDir = join(work, 'demo-laundry')

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: { ...process.env, STARTER_SKIP_INSTALL: '1' },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)

    const rootPkg = JSON.parse(readFileSync(join(targetDir, 'package.json'), 'utf8'))
    assert.equal(rootPkg.name, 'demo-laundry')
    for (const scriptName of [
      'test:e2e',
      'setup:staging',
      'setup:prod',
      'setup:check',
      'setup:github',
      'setup:cloudflare',
    ]) {
      assert.ok(
        rootPkg.scripts?.[scriptName],
        `Expected script "${scriptName}" in bun package.json`,
      )
    }

    const readme = readFileSync(join(targetDir, 'README.md'), 'utf8')
    assert.match(readme, /^# Demo Laundry$/m)
    assert.doesNotMatch(readme, /\*\*PROJECT_NAME\*\*|__PROJECT_NAME__/)

    const envSetupDoc = readFileSync(join(targetDir, 'docs/ENVIRONMENT_SETUP.md'), 'utf8')
    assert.match(envSetupDoc, /^# Environment Setup SOP — Demo Laundry$/m)
    assert.doesNotMatch(envSetupDoc, /\*\*PROJECT_NAME\*\*|__PROJECT_NAME__/)

    const apiPkg = JSON.parse(readFileSync(join(targetDir, 'apps/api/package.json'), 'utf8'))
    assert.equal(apiPkg.name, '@demo-laundry/api')
    assert.match(apiPkg.scripts.dev, /--port 3761\b/)
    assert.match(apiPkg.scripts.dev, /--inspector-port 3769\b/)

    const viteConfig = readFileSync(join(targetDir, 'apps/web/vite.config.ts'), 'utf8')
    assert.match(viteConfig, /port:\s*3760\b/)

    const supabaseToml = readFileSync(join(targetDir, 'supabase/config.toml'), 'utf8')
    assert.match(supabaseToml, /port\s*=\s*3762\b/)
    assert.match(supabaseToml, /port\s*=\s*3763\b/)
    assert.match(supabaseToml, /port\s*=\s*3764\b/)
    assert.match(supabaseToml, /http:\/\/localhost:3760/)

    // Lean .agents/ structure delegating rules/skills/hooks to fullstack-mvp-kit plugin
    assert.ok(existsSync(join(targetDir, '.agents/rules/project-context.md')))
    assert.ok(existsSync(join(targetDir, '.agents/mcp_config.example.json')))
    assert.equal(existsSync(join(targetDir, '.agents/skills')), false)
    assert.equal(existsSync(join(targetDir, '.agents/hooks.json')), false)

    const mcpExample = JSON.parse(
      readFileSync(join(targetDir, '.agents/mcp_config.example.json'), 'utf8'),
    )
    assert.equal(
      mcpExample.mcpServers['cloudflare-demo-laundry']?.serverUrl,
      'https://mcp.cloudflare.com/mcp',
    )

    // Per-project isolated cookie & storage namespaces (zero legacy brand leakage)
    const cookieParse = readFileSync(
      join(targetDir, 'apps/api/src/auth/cookie-parse.ts'),
      'utf8',
    )
    for (const cookieName of [
      'demo_laundry_access',
      'demo_laundry_refresh',
      'demo_laundry_pkce',
      'demo_laundry_org',
      'demo_laundry_session',
    ]) {
      assert.ok(
        cookieParse.includes(`'${cookieName}'`),
        `Expected BFF cookie "${cookieName}" in cookie-parse.ts`,
      )
    }

    const sessionFile = readFileSync(join(targetDir, 'apps/web/src/lib/session.ts'), 'utf8')
    assert.match(sessionFile, /'demo_laundry\.auth\.session'/)

    const mainBranchRes = spawnSync('git', ['show-ref', '--verify', '--quiet', 'refs/heads/main'], {
      cwd: targetDir,
    })
    assert.equal(mainBranchRes.status, 0, 'Expected git branch "main" to exist after scaffold')

    const stagingBranchRes = spawnSync(
      'git',
      ['show-ref', '--verify', '--quiet', 'refs/heads/staging'],
      {
        cwd: targetDir,
      },
    )
    assert.equal(
      stagingBranchRes.status,
      0,
      'Expected git branch "staging" to exist after scaffold',
    )

    const branch = execSync('git symbolic-ref --short HEAD', {
      cwd: targetDir,
      encoding: 'utf8',
    }).trim()
    assert.equal(branch, 'staging')
  })

  it('contains zero leftover reference-project brand identifiers in bin/ and template/', () => {
    const forbidden = /\bmanatek\b|FinanceRepository|--wise-|#163300|#9fe870/i
    const violations = []
    const ignoreDirs = new Set(['node_modules', '.git', 'dist', '.wrangler'])

    function scan(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (ignoreDirs.has(entry.name)) continue
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
          scan(full)
        } else if (
          /\.(ts|tsx|js|mjs|cjs|json|jsonc|md|yml|yaml|toml|sql|css|html|example)$/i.test(
            entry.name,
          )
        ) {
          const content = readFileSync(full, 'utf8')
          if (forbidden.test(content)) {
            violations.push(full.slice(ROOT.length + 1))
          }
        }
      }
    }

    scan(join(ROOT, 'bin'))
    scan(join(ROOT, 'template'))
    assert.deepEqual(
      violations,
      [],
      `Found forbidden reference-project identifiers in: ${violations.join(', ')}`,
    )
  })

  function assertZeroBunInWorkflowsAndPackages(targetDir, pm) {
    const workflowsDir = join(targetDir, '.github', 'workflows')
    const workflowFiles = readdirSync(workflowsDir).filter((file) => file.endsWith('.yml'))
    assert.ok(workflowFiles.length > 0, 'Expected workflow YAML files')
    for (const file of workflowFiles) {
      const content = readFileSync(join(workflowsDir, file), 'utf8')
      assert.doesNotMatch(
        content,
        /\bbunx?\b|setup-bun/,
        `Found residual bun/bunx/setup-bun in .github/workflows/${file} under --pm ${pm}`,
      )
    }

    for (const pkgRel of [
      'package.json',
      'apps/api/package.json',
      'apps/web/package.json',
      'packages/shared/package.json',
    ]) {
      const pkgText = readFileSync(join(targetDir, pkgRel), 'utf8')
      assert.doesNotMatch(
        pkgText,
        /\bbunx?\b|setup-bun/,
        `Found residual bun/bunx/setup-bun in ${pkgRel} under --pm ${pm}`,
      )
    }
  }

  it('rewrites CI workflow when --pm pnpm is selected', () => {
    const work = makeTempDir('fms-pnpm-')
    const targetDir = join(work, 'demo-pnpm')

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'pnpm'],
      {
        cwd: work,
        env: { ...process.env, STARTER_SKIP_INSTALL: '1' },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    const ciYml = readFileSync(join(targetDir, '.github/workflows/ci.yml'), 'utf8')
    assert.match(ciYml, /pnpm\/action-setup@v4/)
    assert.match(ciYml, /cache:\s*pnpm/)
    assert.match(ciYml, /pnpm run lint/)
    assertZeroBunInWorkflowsAndPackages(targetDir, 'pnpm')

    const pnpmPkg = JSON.parse(readFileSync(join(targetDir, 'package.json'), 'utf8'))
    assert.ok(pnpmPkg.scripts?.['setup:staging'])
    assert.ok(pnpmPkg.scripts?.['test:e2e'])
  })

  it('rewrites CI workflow when --pm npm is selected', () => {
    const work = makeTempDir('fms-npm-')
    const targetDir = join(work, 'demo-npm')

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'npm'],
      {
        cwd: work,
        env: { ...process.env, STARTER_SKIP_INSTALL: '1' },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    const ciYml = readFileSync(join(targetDir, '.github/workflows/ci.yml'), 'utf8')
    assert.match(ciYml, /cache:\s*npm/)
    assert.match(ciYml, /npm ci/)
    assert.match(ciYml, /npm run lint/)
    assertZeroBunInWorkflowsAndPackages(targetDir, 'npm')

    const npmPkg = JSON.parse(readFileSync(join(targetDir, 'package.json'), 'utf8'))
    assert.ok(npmPkg.scripts?.['setup:staging'])
    assert.ok(npmPkg.scripts?.['test:e2e'])
  })

  function createStubAgyBin(binDir) {
    const agyPath = join(binDir, 'agy')
    writeFileSync(
      agyPath,
      [
        '#!/bin/sh',
        'echo "$*" >> "$AGY_LOG_FILE"',
        'if [ "$1" = "plugin" ] && [ "$2" = "uninstall" ]; then',
        '  rm -rf "$HOME/.gemini/config/plugins/$3"',
        '  exit 0',
        'fi',
        'if [ "$1" = "plugin" ] && [ "$2" = "install" ]; then',
        '  mkdir -p "$HOME/.gemini/config/plugins"',
        '  case "$3" in',
        '    */plugin)',
        '      mkdir -p "$HOME/.gemini/config/plugins/fullstack-mvp-kit"',
        '      printf \'{"name":"fullstack-mvp-kit","version":"%s"}\\n\' "${AGY_STUB_KIT_VERSION:-0.1.10-beta.2}" > "$HOME/.gemini/config/plugins/fullstack-mvp-kit/plugin.json"',
        '      ;;',
        '    https://github.com/miqdadbadjuber/anti-slop)',
        '      mkdir -p "$HOME/.gemini/config/plugins/antislop/.claude-plugin"',
        '      printf \'{"name":"antislop","version":"%s"}\\n\' "${AGY_STUB_ANTISLOP_VERSION:-3.2.32}" > "$HOME/.gemini/config/plugins/antislop/.claude-plugin/plugin.json"',
        '      ;;',
        '  esac',
        'fi',
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    )
    return agyPath
  }

  it('auto-installs both required Antigravity plugins when missing and agy is in PATH', () => {
    const work = makeTempDir('fms-plugin-install-')
    const tempHome = makeTempDir('fms-home-')
    const stubBin = makeTempDir('fms-bin-')
    const logFile = join(work, 'agy.log')
    const targetDir = join(work, 'demo-plugins')

    createStubAgyBin(stubBin)

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: {
          ...process.env,
          HOME: tempHome,
          PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
          AGY_LOG_FILE: logFile,
          STARTER_SKIP_INSTALL: '1',
          STARTER_FORCE_PLUGIN_INSTALL: '1',
        },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    const invocations = readFileSync(logFile, 'utf8').trim().split('\n')
    assert.deepEqual(invocations, [
      `plugin install ${join(ROOT, 'plugin')}`,
      'plugin install https://github.com/miqdadbadjuber/anti-slop',
    ])
    assert.ok(existsSync(join(tempHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit')))
    assert.ok(existsSync(join(tempHome, '.gemini', 'config', 'plugins', 'antislop')))
    assert.match(
      res.stdout,
      /Antigravity plugin installed \(fullstack-mvp-kit \(includes tactile-design\)\)/,
    )
    assert.match(res.stdout, /Antigravity plugin installed \(antislop\)/)
    assert.doesNotMatch(res.stdout, /Action Required — Install Required Antigravity Plugins/)
  })

  it('skips agy plugin install and reports both detected when plugins already exist', () => {
    const work = makeTempDir('fms-plugin-present-')
    const tempHome = makeTempDir('fms-home-')
    const stubBin = makeTempDir('fms-bin-')
    const logFile = join(work, 'agy.log')
    const targetDir = join(work, 'demo-plugins-present')

    mkdirSync(join(tempHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit'), {
      recursive: true,
    })
    mkdirSync(join(tempHome, '.gemini', 'config', 'plugins', 'antislop'), { recursive: true })
    createStubAgyBin(stubBin)

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: {
          ...process.env,
          HOME: tempHome,
          PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
          AGY_LOG_FILE: logFile,
          STARTER_SKIP_INSTALL: '1',
          STARTER_FORCE_PLUGIN_INSTALL: '1',
        },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    assert.equal(existsSync(logFile), false, 'agy should not be invoked when both plugins exist')
    assert.match(
      res.stdout,
      /Antigravity plugin detected \(fullstack-mvp-kit \(includes tactile-design\)\)/,
    )
    assert.match(res.stdout, /Antigravity plugin detected \(antislop\)/)
    assert.doesNotMatch(res.stdout, /Action Required — Install Required Antigravity Plugins/)
  })

  it('exits 0 and prints Action Required with both plugin URLs when agy is missing from PATH', () => {
    const work = makeTempDir('fms-plugin-missing-agy-')
    const tempHome = makeTempDir('fms-home-')
    const targetDir = join(work, 'demo-missing-agy')
    const pathWithoutAgy = (process.env.PATH || '')
      .split(delimiter)
      .filter((dir) => dir && !existsSync(join(dir, 'agy')))
      .join(delimiter)

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: {
          ...process.env,
          HOME: tempHome,
          PATH: pathWithoutAgy,
          STARTER_SKIP_INSTALL: '1',
          STARTER_FORCE_PLUGIN_INSTALL: '1',
        },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    assert.match(res.stdout, /Action Required/)
    assert.ok(
      res.stdout.includes(
        'agy plugin install https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin',
      ),
      `Expected fullstack-mvp-kit install URL in stdout:\n${res.stdout}`,
    )
    assert.ok(
      res.stdout.includes('agy plugin install https://github.com/miqdadbadjuber/anti-slop'),
      `Expected antislop install URL in stdout:\n${res.stdout}`,
    )
  })

  it('auto-upgrades outdated fullstack-mvp-kit during scaffold and preserves local symlinks', () => {
    const work = makeTempDir('fms-plugin-upgrade-')
    const tempHome = makeTempDir('fms-home-')
    const stubBin = makeTempDir('fms-bin-')
    const logFile = join(work, 'agy.log')
    const targetDir = join(work, 'demo-upgrade')

    const kitDir = join(tempHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit')
    const antislopDir = join(tempHome, '.gemini', 'config', 'plugins', 'antislop', '.claude-plugin')
    mkdirSync(kitDir, { recursive: true })
    mkdirSync(antislopDir, { recursive: true })
    writeFileSync(
      join(kitDir, 'plugin.json'),
      JSON.stringify({ name: 'fullstack-mvp-kit', version: '0.0.1' }),
    )
    writeFileSync(
      join(antislopDir, 'plugin.json'),
      JSON.stringify({ name: 'antislop', version: '3.2.32' }),
    )
    createStubAgyBin(stubBin)

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: {
          ...process.env,
          HOME: tempHome,
          PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
          AGY_LOG_FILE: logFile,
          STARTER_SKIP_INSTALL: '1',
          STARTER_FORCE_PLUGIN_INSTALL: '1',
        },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)
    const invocations = readFileSync(logFile, 'utf8').trim().split('\n')
    assert.deepEqual(invocations, [
      'plugin uninstall fullstack-mvp-kit',
      `plugin install ${join(ROOT, 'plugin')}`,
    ])
    assert.match(res.stdout, /Antigravity plugin updated/)

    // Now test symlink preservation
    const symlinkHome = makeTempDir('fms-symlink-home-')
    const symlinkLog = join(work, 'agy-symlink.log')
    mkdirSync(join(symlinkHome, '.gemini', 'config', 'plugins'), { recursive: true })
    symlinkSync(
      join(ROOT, 'plugin'),
      join(symlinkHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit'),
    )
    mkdirSync(join(symlinkHome, '.gemini', 'config', 'plugins', 'antislop'), { recursive: true })

    const symlinkRes = spawnSync(
      process.execPath,
      [CLI_PATH, join(work, 'demo-symlink'), '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: {
          ...process.env,
          HOME: symlinkHome,
          PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
          AGY_LOG_FILE: symlinkLog,
          STARTER_SKIP_INSTALL: '1',
          STARTER_FORCE_PLUGIN_INSTALL: '1',
        },
        encoding: 'utf8',
      },
    )

    assert.equal(symlinkRes.status, 0, symlinkRes.stderr)
    assert.equal(existsSync(symlinkLog), false, 'agy must not run when plugin is a symlink')
    assert.match(symlinkRes.stdout, /Antigravity plugin linked locally.*symlink/)
  })

  function runCliAsync(args, { cwd, env }) {
    return new Promise((resolveSpawn, rejectSpawn) => {
      const child = spawn(process.execPath, [CLI_PATH, ...args], { cwd, env })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8')
      })
      child.on('error', rejectSpawn)
      child.on('close', (status) => {
        resolveSpawn({ status, stdout, stderr })
      })
    })
  }

  it('supports update-plugin (--check, update, plugin update alias, --ref, --all, symlink skip)', async () => {
    let kitRemoteVersion = '9.9.9'
    let antislopRemoteVersion = '9.9.9'
    const server = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/antislop.json') {
        res.end(JSON.stringify({ name: 'antislop', version: antislopRemoteVersion }))
      } else {
        res.end(JSON.stringify({ name: 'fullstack-mvp-kit', version: kitRemoteVersion }))
      }
    })
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const port = server.address().port
    const kitManifestUrl = `http://127.0.0.1:${port}/plugin.json`
    const antislopManifestUrl = `http://127.0.0.1:${port}/antislop.json`

    try {
      const work = makeTempDir('fms-update-cmd-')
      const tempHome = makeTempDir('fms-update-home-')
      const stubBin = makeTempDir('fms-update-bin-')
      const logFile = join(work, 'agy-update.log')
      createStubAgyBin(stubBin)

      const kitDir = join(tempHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit')
      const antislopDir = join(
        tempHome,
        '.gemini',
        'config',
        'plugins',
        'antislop',
        '.claude-plugin',
      )
      mkdirSync(kitDir, { recursive: true })
      mkdirSync(antislopDir, { recursive: true })
      writeFileSync(
        join(kitDir, 'plugin.json'),
        JSON.stringify({ name: 'fullstack-mvp-kit', version: '0.1.0' }),
      )
      writeFileSync(
        join(antislopDir, 'plugin.json'),
        JSON.stringify({ name: 'antislop', version: '3.2.0' }),
      )

      const baseEnv = {
        ...process.env,
        HOME: tempHome,
        PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
        AGY_LOG_FILE: logFile,
        STARTER_PLUGIN_MANIFEST_URL: kitManifestUrl,
        STARTER_ANTISLOP_MANIFEST_URL: antislopManifestUrl,
        AGY_STUB_KIT_VERSION: '9.9.9',
        AGY_STUB_ANTISLOP_VERSION: '9.9.9',
      }

      // 1. --check does not invoke agy
      const checkRes = await runCliAsync(['update-plugin', '--check'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(checkRes.status, 0, checkRes.stderr)
      assert.match(checkRes.stdout, /update available: v0\.1\.0 → v9\.9\.9/)
      assert.equal(existsSync(logFile), false)

      // 2. update-plugin --all updates both, preferring remoteUrl first
      const updateAllRes = await runCliAsync(['update-plugin', '--all'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(updateAllRes.status, 0, `${updateAllRes.stdout}\n${updateAllRes.stderr}`)
      assert.deepEqual(readFileSync(logFile, 'utf8').trim().split('\n'), [
        'plugin uninstall fullstack-mvp-kit',
        'plugin install https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin',
        'plugin uninstall antislop',
        'plugin install https://github.com/miqdadbadjuber/anti-slop',
      ])

      // 3. Re-running when up to date skips agy
      rmSync(logFile, { force: true })
      const upToDateRes = await runCliAsync(['plugin', 'update'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(upToDateRes.status, 0, upToDateRes.stderr)
      assert.match(upToDateRes.stdout, /already up to date \(v9\.9\.9\)/)
      assert.equal(existsSync(logFile), false)

      // 4. --ref installs from tag URL and invalid --ref exits 1
      const refRes = await runCliAsync(['update-plugin', '--force', '--ref', 'v0.1.10'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(refRes.status, 0, refRes.stderr)
      assert.deepEqual(readFileSync(logFile, 'utf8').trim().split('\n'), [
        'plugin uninstall fullstack-mvp-kit',
        'plugin install https://github.com/KangAbbad/fullstack-mvp/tree/v0.1.10/plugin',
      ])

      const badRefRes = await runCliAsync(['update-plugin', '--ref', '../bad'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(badRefRes.status, 1)
      assert.match(badRefRes.stderr, /Invalid Git ref/)

      // 5. Symlinked plugin is skipped by update-plugin
      rmSync(kitDir, { recursive: true, force: true })
      rmSync(logFile, { force: true })
      symlinkSync(join(ROOT, 'plugin'), kitDir)
      const symUpdateRes = await runCliAsync(['update-plugin'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(symUpdateRes.status, 0, symUpdateRes.stderr)
      assert.match(symUpdateRes.stdout, /symlinked locally/)
      assert.equal(existsSync(logFile), false)
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose))
    }
  })

  it('defaults to locale=id and type=dashboard when preset flags are omitted', () => {
    const work = makeTempDir('fms-preset-default-')
    const targetDir = join(work, 'demo-default-preset')

    const res = spawnSync(
      process.execPath,
      [CLI_PATH, targetDir, '--yes', '--no-global-mcp', '--pm', 'bun'],
      {
        cwd: work,
        env: { ...process.env, STARTER_SKIP_INSTALL: '1' },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)

    const rootEnv = readFileSync(join(targetDir, '.env.example'), 'utf8')
    assert.match(rootEnv, /^VITE_APP_LOCALE=id-ID$/m)
    assert.match(rootEnv, /^VITE_APP_TIMEZONE=Asia\/Jakarta$/m)
    assert.match(rootEnv, /^APP_LOCALE=id-ID$/m)
    assert.match(rootEnv, /^APP_TIMEZONE=Asia\/Jakarta$/m)

    const webEnv = readFileSync(join(targetDir, 'apps/web/.env.example'), 'utf8')
    assert.match(webEnv, /^VITE_APP_LOCALE=id-ID$/m)
    assert.match(webEnv, /^VITE_APP_TIMEZONE=Asia\/Jakarta$/m)

    const apiEnv = readFileSync(join(targetDir, 'apps/api/.env.example'), 'utf8')
    assert.match(apiEnv, /^APP_LOCALE=id-ID$/m)
    assert.match(apiEnv, /^APP_TIMEZONE=Asia\/Jakarta$/m)

    const projectContext = readFileSync(join(targetDir, '.agents/rules/project-context.md'), 'utf8')
    assert.match(projectContext, /`type=dashboard`, `locale=id` \(`id-ID`, `Asia\/Jakarta`\)/)

    assert.match(
      res.stdout,
      /Starter preset configured \(type: dashboard, locale: id → id-ID \/ Asia\/Jakarta\)/,
    )
    assert.match(res.stdout, /Tipe starter: dashboard \| Locale: id \(id-ID, Asia\/Jakarta\)/)
  })

  it('applies --locale en and --type saas to env templates, project context, and starter prompt', () => {
    const work = makeTempDir('fms-preset-en-saas-')
    const targetDir = join(work, 'demo-en-saas')

    const res = spawnSync(
      process.execPath,
      [
        CLI_PATH,
        targetDir,
        '--yes',
        '--no-global-mcp',
        '--pm',
        'bun',
        '--locale',
        'en',
        '--type=saas',
      ],
      {
        cwd: work,
        env: { ...process.env, STARTER_SKIP_INSTALL: '1' },
        encoding: 'utf8',
      },
    )

    assert.equal(res.status, 0, `CLI exited ${res.status}:\n${res.stdout}\n${res.stderr}`)

    const rootEnv = readFileSync(join(targetDir, '.env.example'), 'utf8')
    assert.match(rootEnv, /^VITE_APP_LOCALE=en-US$/m)
    assert.match(rootEnv, /^VITE_APP_TIMEZONE=UTC$/m)
    assert.match(rootEnv, /^APP_LOCALE=en-US$/m)
    assert.match(rootEnv, /^APP_TIMEZONE=UTC$/m)

    const webEnv = readFileSync(join(targetDir, 'apps/web/.env.example'), 'utf8')
    assert.match(webEnv, /^VITE_APP_LOCALE=en-US$/m)
    assert.match(webEnv, /^VITE_APP_TIMEZONE=UTC$/m)

    const apiEnv = readFileSync(join(targetDir, 'apps/api/.env.example'), 'utf8')
    assert.match(apiEnv, /^APP_LOCALE=en-US$/m)
    assert.match(apiEnv, /^APP_TIMEZONE=UTC$/m)

    const projectContext = readFileSync(join(targetDir, '.agents/rules/project-context.md'), 'utf8')
    assert.match(projectContext, /`type=saas`, `locale=en` \(`en-US`, `UTC`\)/)

    assert.match(res.stdout, /Starter preset configured \(type: saas, locale: en → en-US \/ UTC\)/)
    assert.match(res.stdout, /Tipe starter: saas \| Locale: en \(en-US, UTC\)/)
  })

  it('rejects unsupported --locale and --type values with exit code 1', () => {
    const work = makeTempDir('fms-preset-invalid-')

    const badLocale = spawnSync(
      process.execPath,
      [CLI_PATH, join(work, 'bad-locale'), '--yes', '--no-global-mcp', '--locale', 'fr'],
      { cwd: work, env: { ...process.env, STARTER_SKIP_INSTALL: '1' }, encoding: 'utf8' },
    )
    assert.equal(badLocale.status, 1)
    assert.match(badLocale.stderr, /Unsupported locale "fr"/)

    const badType = spawnSync(
      process.execPath,
      [CLI_PATH, join(work, 'bad-type'), '--yes', '--no-global-mcp', '--type', 'blog'],
      { cwd: work, env: { ...process.env, STARTER_SKIP_INSTALL: '1' }, encoding: 'utf8' },
    )
    assert.equal(badType.status, 1)
    assert.match(badType.stderr, /Unsupported starter type "blog"/)
  })

  it('installs Antigravity-only plugins on install-plugin and rejects removed --target flag', async () => {
    let kitRemoteVersion = '9.9.9'
    let antislopRemoteVersion = '9.9.9'
    const server = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/antislop.json') {
        res.end(JSON.stringify({ name: 'antislop', version: antislopRemoteVersion }))
      } else {
        res.end(JSON.stringify({ name: 'fullstack-mvp-kit', version: kitRemoteVersion }))
      }
    })
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const port = server.address().port
    const kitManifestUrl = `http://127.0.0.1:${port}/plugin.json`
    const antislopManifestUrl = `http://127.0.0.1:${port}/antislop.json`

    try {
      const work = makeTempDir('fms-agy-install-')
      const tempHome = makeTempDir('fms-agy-home-')
      const stubBin = makeTempDir('fms-agy-bin-')
      const logFile = join(work, 'agy-install.log')
      createStubAgyBin(stubBin)

      const baseEnv = {
        ...process.env,
        HOME: tempHome,
        PATH: `${stubBin}${delimiter}${process.env.PATH || ''}`,
        AGY_LOG_FILE: logFile,
        STARTER_PLUGIN_MANIFEST_URL: kitManifestUrl,
        STARTER_ANTISLOP_MANIFEST_URL: antislopManifestUrl,
        AGY_STUB_KIT_VERSION: '9.9.9',
        AGY_STUB_ANTISLOP_VERSION: '9.9.9',
      }

      const rejectedTarget = await runCliAsync(['install-plugin', '--target', 'cursor'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(rejectedTarget.status, 1)
      assert.match(rejectedTarget.stderr, /Unknown option "--target" for install-plugin/)

      const checkBefore = await runCliAsync(['update-plugin', '--check'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(checkBefore.status, 0, checkBefore.stderr)
      assert.match(checkBefore.stdout, /fullstack-mvp-kit is not installed/)

      const installRes = await runCliAsync(['install-plugin'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(installRes.status, 0, `${installRes.stdout}\n${installRes.stderr}`)
      assert.match(installRes.stdout, /Updated Antigravity plugin fullstack-mvp-kit/)
      assert.match(installRes.stdout, /Updated Antigravity plugin antislop/)
      assert.deepEqual(readFileSync(logFile, 'utf8').trim().split('\n'), [
        'plugin install https://github.com/KangAbbad/fullstack-mvp/tree/main/plugin',
        'plugin install https://github.com/miqdadbadjuber/anti-slop',
      ])
      assert.ok(existsSync(join(tempHome, '.gemini', 'config', 'plugins', 'fullstack-mvp-kit')))
      assert.ok(existsSync(join(tempHome, '.gemini', 'config', 'plugins', 'antislop')))
      assert.equal(existsSync(join(tempHome, '.cursor')), false)

      const checkAfter = await runCliAsync(['update-plugin', '--check'], {
        cwd: work,
        env: baseEnv,
      })
      assert.equal(checkAfter.status, 0, checkAfter.stderr)
      assert.match(checkAfter.stdout, /fullstack-mvp-kit is up to date/)
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose))
    }
  })

  it('prints usage and all supported flags on --help and -h', () => {
    for (const flag of ['--help', '-h']) {
      const res = spawnSync(process.execPath, [CLI_PATH, flag], { encoding: 'utf8' })
      assert.equal(res.status, 0, `${flag} exited ${res.status}:\n${res.stderr}`)
      assert.match(res.stdout, /--pm <bun\|pnpm\|npm>/)
      assert.match(res.stdout, /--locale <id\|en>/)
      assert.match(res.stdout, /--type <dashboard\|saas\|minimal>/)
      assert.match(res.stdout, /install-plugin \| update-plugin/)
      assert.match(
        res.stdout,
        /Install\/update Antigravity plugin\/ \+ antislop in ~\/\.gemini\/config\/plugins\//,
      )
      assert.doesNotMatch(res.stdout, /--target|cursor/i)
      assert.match(res.stdout, /sync-infra \[target-dir\]/)
      assert.match(res.stdout, /-y, --yes/)
      assert.match(res.stdout, /--no-global-mcp/)
      assert.match(res.stdout, /-h, --help/)
    }
  })
})
