import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, it } from 'node:test'

const ROOT = resolve(import.meta.dirname, '..')
const AGY_PLUGIN_DIR = join(ROOT, 'plugin')

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', '.wrangler'])

function walkAllFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkAllFiles(full))
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
  return out.sort()
}

function isTextFile(filePath) {
  return /\.(md|mdc|json|jsonc|mjs|js|ts|yml|yaml|svg|txt)$/i.test(filePath)
}

function scanDirectoryForPatterns(dir, rules, baseLabel) {
  const hits = []
  for (const file of walkAllFiles(dir)) {
    if (!isTextFile(file)) continue
    const content = readFileSync(file, 'utf8')
    const rel = `${baseLabel}/${file.slice(dir.length + 1)}`
    for (const rule of rules) {
      if (rule.regex.test(content)) {
        hits.push(`${rel} (${rule.label})`)
      }
    }
  }
  return hits
}

const CURSOR_ONLY_RULES = [
  { label: 'cursor-plugin', regex: /cursor-plugin/i },
  { label: '.cursor/', regex: /\.cursor\//i },
  { label: 'beforeShellExecution', regex: /\bbeforeShellExecution\b/i },
  { label: 'sessionStart', regex: /\bsessionStart\b/ },
  { label: 'AwaitShell', regex: /\bAwaitShell\b/i },
  { label: 'additional_context', regex: /\badditional_context\b/i },
]

describe('Antigravity plugin isolation & SemVer parity', () => {
  it('plugin/ contains zero Cursor-only tokens or paths', () => {
    const hits = scanDirectoryForPatterns(AGY_PLUGIN_DIR, CURSOR_ONLY_RULES, 'plugin')
    assert.deepEqual(hits, [], `Found Cursor-only tokens in plugin/: ${hits.join(', ')}`)
  })

  it('maintains 3-way SemVer parity across package.json, .release-please-manifest.json, and plugin/plugin.json', () => {
    const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    const rpManifest = JSON.parse(readFileSync(join(ROOT, '.release-please-manifest.json'), 'utf8'))
    const agyManifest = JSON.parse(readFileSync(join(AGY_PLUGIN_DIR, 'plugin.json'), 'utf8'))
    const rpConfig = JSON.parse(readFileSync(join(ROOT, 'release-please-config.json'), 'utf8'))

    const semverRe = /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
    const versions = {
      'package.json': rootPkg.version,
      '.release-please-manifest.json': rpManifest['.'],
      'plugin/plugin.json': agyManifest.version,
    }

    for (const [label, ver] of Object.entries(versions)) {
      assert.match(String(ver), semverRe, `${label} must have a valid SemVer version`)
    }

    assert.equal(versions['.release-please-manifest.json'], versions['package.json'])
    assert.equal(versions['plugin/plugin.json'], versions['package.json'])

    const extraPaths = (rpConfig.packages?.['.']?.['extra-files'] ?? []).map((entry) =>
      typeof entry === 'string' ? entry : entry.path,
    )
    assert.ok(
      extraPaths.includes('plugin/plugin.json'),
      'release-please-config.json must track plugin/plugin.json',
    )
    assert.equal(
      extraPaths.some((entry) => entry.toLowerCase().includes('cursor')),
      false,
      'release-please-config.json must not track Cursor plugin manifests',
    )
  })
})
