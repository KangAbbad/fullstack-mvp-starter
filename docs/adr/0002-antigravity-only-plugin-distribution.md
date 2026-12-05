# 0002: Distribusi Plugin Khusus Antigravity (`plugin/`)

- **Status**: Accepted
- **Date**: 2026-12-05

## Context

[ADR 0001](./0001-isolated-multi-editor-plugin-and-sync-infra.md) sebelumnya mengatur dua direktori plugin terpisah di monorepo (`plugin/` untuk Antigravity dan `plugin-cursor/` untuk Cursor) agar tiap editor menerima konteks dan hook yang terisolasi. Dalam praktiknya, seluruh alur kerja proyek (scaffolding MCP, `/strategy-handoff-breakdown`, `/swarm`, dan pemasangan otomatis `agy plugin install`) berjalan di Antigravity. Memelihara `plugin-cursor/` menggandakan penyuntingan skill, aturan, dan gate paritas versi 4-arah tanpa manfaat operasional nyata.

## Decision

1. **Hapus Distribusi Plugin Cursor**: Direktori `plugin-cursor/` dihapus permanen dari repositori bersama artefak lokal `~/.cursor/plugins/local/fullstack-mvp-kit-cursor`.
2. **CLI Khusus Antigravity**: `bin/cli.mjs` hanya menargetkan Antigravity (`plugin/` dan `antislop` di `~/.gemini/config/plugins/`). Flag `--target` serta helper Cursor dihapus dari `install-plugin` dan `update-plugin`.
3. **Paritas Versi 3-Arah**: Versi rilis dikunci pada `package.json`, `.release-please-manifest.json`, dan `plugin/plugin.json` melalui `release-please-config.json`.
4. **Penjaga Zero-Leakage Tetap Aktif**: `tests/editor-isolation.test.mjs` tetap melarang token atau path khusus Cursor masuk ke `plugin/`, sementara keputusan `sync-infra` dari ADR 0001 tetap berlaku penuh.

## Alternatives Considered

- **Mempertahankan `plugin-cursor/` sebagai Paket Arsip**: Tetap membebani sinkronisasi setiap kali aturan atau skill berubah dan memicu kebingungan jalur instalasi pada README serta CLI.
- **Menghasilkan `plugin-cursor/` secara Otomatis dari `plugin/`**: Tetap memerlukan pemeliharaan generator, pemetaan hook berbeda, dan pengujian lintas-editor untuk target yang tidak digunakan.

## Consequences

### Positif

- Seluruh pembaruan skill, rules, dan hooks cukup dilakukan di `plugin/` tanpa duplikasi.
- Antarmuka CLI (`install-plugin`, `update-plugin`) dan dokumentasi onboarding menjadi lebih ringkas.
- Pipeline rilis `release-please` cukup menjaga konsistensi satu manifes plugin (`plugin/plugin.json`).

### Negatif / Trade-off

- Pengguna yang ingin memakai aturan ini di editor lain harus mengekstrak atau menyalin isi `plugin/` secara manual karena tidak ada lagi bundel terkelola di luar Antigravity.
