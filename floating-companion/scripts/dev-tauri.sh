#!/usr/bin/env bash
set -euo pipefail

export PATH="${HOME}/.local/bin:${PATH}"

MAX_ATTEMPTS=60

echo "Waiting for SpacetimeDB and publishing module..."
for attempt in $(seq 1 "${MAX_ATTEMPTS}"); do
  if pnpm spacetime:publish:local; then
    echo "SpacetimeDB is ready."
    break
  fi

  if [[ "${attempt}" -eq "${MAX_ATTEMPTS}" ]]; then
    echo "SpacetimeDB did not become ready in time." >&2
    exit 1
  fi

  echo "Publish failed (attempt ${attempt}/${MAX_ATTEMPTS}), retrying in 1s..."
  sleep 1
done

echo "Starting Tauri dev..."
exec pnpm tauri dev
