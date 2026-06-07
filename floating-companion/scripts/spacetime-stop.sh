#!/usr/bin/env bash
set -euo pipefail

export PATH="${HOME}/.local/bin:${PATH}"

SPACETIME_DATA_DIR="${SPACETIME_DATA_DIR:-${HOME}/.local/share/spacetime/data}"
PID_FILE="${SPACETIME_DATA_DIR}/spacetime.pid"

if [[ -f "${PID_FILE}" ]]; then
  pid="$(tr -d '[:space:]' < "${PID_FILE}")"

  if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
    echo "Stopping existing SpacetimeDB server (pid ${pid})..."
    kill "${pid}" 2>/dev/null || true

    for _ in {1..20}; do
      if ! kill -0 "${pid}" 2>/dev/null; then
        break
      fi
      sleep 0.25
    done

    if kill -0 "${pid}" 2>/dev/null; then
      echo "Force-stopping SpacetimeDB server (pid ${pid})..."
      kill -9 "${pid}" 2>/dev/null || true
    fi
  fi

  rm -f "${PID_FILE}"
fi

if pgrep -f spacetimedb-standalone >/dev/null 2>&1; then
  echo "Stopping leftover spacetimedb-standalone processes..."
  pkill -f spacetimedb-standalone 2>/dev/null || true
  sleep 0.5
fi
