#!/usr/bin/env bash
set -euo pipefail

export PATH="${HOME}/.local/bin:${PATH}"

bash "$(dirname "$0")/spacetime-stop.sh"
spacetime server set-default local >/dev/null 2>&1 || true
echo "Starting SpacetimeDB on http://127.0.0.1:3000"
exec spacetime start
