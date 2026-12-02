#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PACKAGE="${1:-$ROOT/src-tauri/target/release/bundle/deb/Recettes_0.3.0_amd64.deb}"

test -f "$PACKAGE"
test "$(dpkg-deb -f "$PACKAGE" Architecture)" = "amd64"
test "$(dpkg-deb -f "$PACKAGE" Package)" = "recettes"
test -f "$ROOT/LICENSE"
grep -q "MIT License" "$ROOT/LICENSE"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
dpkg-deb -x "$PACKAGE" "$tmp"
test -x "$tmp/usr/bin/recettes"
test -f "$tmp/usr/share/applications/Recettes.desktop"
grep -q "^Exec=recettes$" "$tmp/usr/share/applications/Recettes.desktop"
grep -q "^Name=Recettes$" "$tmp/usr/share/applications/Recettes.desktop"
grep -q '^    "targets": \["deb"\]' "$ROOT/src-tauri/tauri.conf.json"
! grep -R -E "tauri-plugin-updater|updater|autoUpdate|auto_update" \
  "$ROOT/src-tauri" "$ROOT/app/src" --exclude-dir=target --exclude-dir=node_modules

printf "Verified %s\\n" "$PACKAGE"
