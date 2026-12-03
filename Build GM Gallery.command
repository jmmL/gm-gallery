#!/bin/zsh
set -euo pipefail
cd "${0:A:h}"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "GM Gallery needs Node.js 24 or newer to build."
  echo "Install Node.js 24 from https://nodejs.org, then double-click this file again."
  read "?Press Return to close."
  exit 1
fi

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if (( node_major < 24 )); then
  echo "GM Gallery needs Node.js 24 or newer; this Mac is using $(node --version)."
  read "?Press Return to close."
  exit 1
fi

echo "Installing GM Gallery build dependencies…"
npm ci
echo "Building the Apple Silicon Mac app…"
npm run dist:mac
echo "Build complete. Opening the release folder…"
open release
read "?Press Return to close."
