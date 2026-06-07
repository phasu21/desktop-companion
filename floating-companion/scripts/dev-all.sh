#!/usr/bin/env bash
set -euo pipefail

export PATH="${HOME}/.local/bin:${PATH}"

# Stop any existing server before concurrent startup to avoid publish racing a restart.
bash "$(dirname "$0")/spacetime-stop.sh"

exec pnpm exec concurrently -k -n spacetime,tauri -c blue,magenta \
  "bash scripts/spacetime-start.sh" \
  "bash scripts/dev-tauri.sh"
