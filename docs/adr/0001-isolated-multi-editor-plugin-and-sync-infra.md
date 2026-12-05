# 0001: Distribusi Plugin Multi-Editor Terisolasi Murni dan `sync-infra`

- **Status**: Superseded in part by [0002](./0002-antigravity-only-plugin-distribution.md) (distribusi multi-editor `plugin-cursor/` dihentikan; `sync-infra` dan monorepo `plugin/` tetap berlaku)
- **Date**: 2026-12-05

## Context

Monorepo `fullstack-mvp` mendistribusikan starter template (`template/`), CLI scaffolder (`bin/cli.mjs`), serta bundel plugin untuk dua editor AI yang berbeda: Antigravity dan Cursor. Sebelumnya, folder plugin terpisah di luar repositori utama menyebabkan divergensi isi skill, kebocoran istilah atau path antar-editor (misalnya referensi `.gemini` atau nama tool Antigravity di bundel Cursor, atau sebaliknya), dan menyulitkan sinkronisasi pembaruan infrastruktur ke proyek turunan yang sudah berjalan.

## Decision

1. **Satu Sumber Kebenaran di Monorepo**: Seluruh artefak plugin dikelola langsung di dalam repositori `fullstack-mvp` pada dua direktori terpisah: `plugin/` untuk Antigravity (`~/.gemini/config/plugins/fullstack-mvp-kit`) dan `plugin-cursor/` untuk Cursor (`~/.cursor/plugins/local/fullstack-mvp-kit-cursor`). Folder saudara lama di luar repositori dihapus setelah seluruh diff disalvage.
2. **Isolasi Lintas-Editor 100%**: `plugin/` harus bebas total dari token, path, nama tool, maupun payload hook milik Cursor (`.cursor`, `.cursor-plugin`, `beforeShellExecution`, `sessionStart`). Sebaliknya, `plugin-cursor/` harus bebas total dari token, path, maupun nama tool milik Antigravity (`.gemini`, `.agent`, `update_steps`, `invoke_subagent`, `run_command`). Gate uji otomatis (`tests/editor-isolation.test.mjs`) menegakkan aturan ini di CI.
3. **Paritas Versi Manifes Terkunci**: Versi di `package.json`, `.claude-plugin/plugin.json` / `plugin/` manifest, `plugin-cursor/.cursor-plugin/plugin.json`, dan `release-please-config.json` dikunci seragam oleh gate integritas.
4. **Subcommand `fullstack-mvp sync-infra`**: CLI menyediakan `sync-infra [target-dir] [--dry-run]` untuk memperbarui skrip infrastruktur proyek turunan (`scripts/setup-*.mjs`, `scripts/lint-*.mjs`, `.githooks/pre-commit`, `.github/workflows/*.yml`) dengan mempertahankan slug proyek serta package manager (`bun`, `pnpm`, atau `npm`) tanpa menyentuh `apps/` maupun `packages/`.

## Alternatives Considered

- **Satu Bundel Plugin Bersama dengan Kondisional Runtime**: Berisiko tinggi membocorkan instruksi atau nama tool yang tidak dikenali editor tujuan ke konteks model.
- **Menyimpan Plugin di Repositori Terpisah**: Memecah histori perubahan antara starter template, CLI, dan aturan skill yang seharusnya berevolusi bersama.
- **Menimpa Seluruh Proyek saat Upgrade**: Tidak aman untuk proyek turunan yang sudah memiliki kode bisnis di `apps/` dan `packages/`.

## Consequences

### Positif

- Setiap editor menerima konteks instruksi, hook, dan manifest yang valid tanpa noise lintas-editor.
- Proyek turunan dapat menerima perbaikan setup script, linter, dan workflow CI secara deterministik melalui `sync-infra`.
- Perubahan versi dan rilis terkoordinasi dalam satu repositori melalui `release-please`.

### Negatif / Trade-off

- Perubahan pada aturan atau skill bersama harus disinkronkan ke `plugin/` dan `plugin-cursor/` sambil menjaga isolasi terminologi masing-masing editor.
- Membutuhkan test isolasi otomatis agar tidak terjadi regresi saat kontributor menyunting salah satu bundel.
