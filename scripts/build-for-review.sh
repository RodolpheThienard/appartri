#!/usr/bin/env bash
# Builds the Firefox package of Appartri from this source tree, for Mozilla's review (see BUILD.md).
# Usage, from the root of the extracted sources:  bash scripts/build-for-review.sh
# Output: .output/firefox-mv3/ (the files of the submitted package) and .output/appartri-<version>-firefox.zip.
set -euo pipefail
cd "$(dirname "$0")/.."

# 1. Node.js 22 (22.12 or later) and npm 10: installed with nvm when missing.
need_node() {
  command -v node >/dev/null 2>&1 || return 0
  local major minor
  major=$(node -p 'process.versions.node.split(".")[0]')
  minor=$(node -p 'process.versions.node.split(".")[1]')
  [ "$major" -ne 22 ] || [ "$minor" -lt 12 ]
}
if need_node; then
  echo "build: Node.js 22.12+ not found, installing it with nvm (https://github.com/nvm-sh/nvm)…"
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
  fi
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm install 22
  nvm use 22
fi
echo "build: node $(node -v), npm $(npm -v)"

# 2. Dependencies, exactly as locked (package-lock.json).
npm ci --no-audit --no-fund

# 3. Build (WXT + Vite): bundles and minifies src/ into .output/firefox-mv3, then zips it.
npm run zip

version=$(node -p 'require("./package.json").version')
echo "build: done. Package files: .output/firefox-mv3/ — archive: .output/appartri-${version}-firefox.zip"
echo "build: to compare with the submitted package: unzip it into a folder and run"
echo "       diff -r <that folder> .output/firefox-mv3"
