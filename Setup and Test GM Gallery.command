#!/bin/zsh
set -euo pipefail

cd "${0:A:h}"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "GM Gallery needs Node.js 20 or newer."
  echo "Install the current LTS release from https://nodejs.org, then run this file again."
  read "?Press Return to close."
  exit 1
fi

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if (( node_major < 20 )); then
  echo "GM Gallery needs Node.js 20 or newer; this Mac is using $(node --version)."
  read "?Press Return to close."
  exit 1
fi

echo "Installing exact locked dependencies…"
npm ci
echo "Running tests, building, and creating the sample PDF…"
npm run test:local
echo "Checks passed. Launching GM Gallery…"
npm start
