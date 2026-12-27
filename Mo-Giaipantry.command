#!/bin/bash
# Prepare this checkout for a physical iPhone or the Xcode simulator.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! xcrun --find simctl >/dev/null 2>&1; then
  echo 'Cài và mở Xcode, sau đó chọn Xcode trong Settings → Locations → Command Line Tools.'
  exit 1
fi
if ! command -v npm >/dev/null || ! node -e 'const [m,v]=process.versions.node.split(".").map(Number);process.exit(m>22||m===22&&v>=12?0:1)' ; then
  echo 'Cài Node.js 22.12 hoặc mới hơn từ https://nodejs.org/ rồi chạy lại.'
  exit 1
fi
npm ci --no-audit --no-fund
npm run cap:ios
