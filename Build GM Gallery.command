#!/bin/zsh
set -e
cd "${0:A:h}"

if ! command -v npm >/dev/null 2>&1; then
  echo "GM Gallery needs Node.js 20 or newer to build."
  echo "Install the LTS version from https://nodejs.org, then double-click this file again."
  read "?Press Return to close."
  exit 1
fi

echo "Installing GM Gallery build dependencies…"
npm install
echo "Building the Apple Silicon Mac app…"
npm run dist:mac
echo "Build complete. Opening the release folder…"
open release
read "?Press Return to close."
