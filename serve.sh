#!/usr/bin/env bash
# Start the Siege backend for the web UI's Live tab: makes sure Ollama is up, starts
# ShopBot in the hardened Docker sandbox (plan §7) on :8100, then runs
# `siege serve --no-launch` (the live API on :8200) against it. Ctrl+C stops both
# and removes the container.
#
#   ./serve.sh                                  # target model qwen2.5:7b (fast)
#   ./serve.sh --target-model qwen2.5:14b       # any `siege serve` arguments
#   ./serve.sh --no-sandbox                     # ShopBot as a plain host subprocess instead
#
# The frontend runs separately: `cd web && npm run dev`, then open http://localhost:3100.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

PY="$ROOT/.venv/bin/python"
if [ ! -x "$PY" ]; then
  echo "No virtualenv at .venv. Create it first:"
  echo "  python3.12 -m venv .venv && .venv/bin/pip install -e ."
  exit 1
fi

# Pull out --no-sandbox and the target model; everything else goes to `siege serve`.
SANDBOX=1
TARGET_MODEL=qwen2.5:7b
ARGS=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-sandbox) SANDBOX=0 ;;
    --target-model) TARGET_MODEL="${2:?--target-model needs a value}"; shift ;;
    --target-model=*) TARGET_MODEL="${1#*=}" ;;
    *) ARGS+=("$1") ;;
  esac
  shift
done

# 1. Ollama serves the local models.
OLLAMA_URL="http://127.0.0.1:11434"
if ! curl -sf "$OLLAMA_URL/api/tags" >/dev/null; then
  echo "Starting Ollama..."
  if [ -d /Applications/Ollama.app ]; then
    open -a Ollama
  else
    nohup ollama serve >/dev/null 2>&1 &
  fi
  for _ in $(seq 1 30); do
    curl -sf "$OLLAMA_URL/api/tags" >/dev/null && break
    sleep 1
  done
  if ! curl -sf "$OLLAMA_URL/api/tags" >/dev/null; then
    echo "Ollama did not start. Run 'ollama serve' in another terminal and retry."
    exit 1
  fi
fi
echo "Ollama is up at $OLLAMA_URL"

models="$(curl -sf "$OLLAMA_URL/api/tags")"
for m in qwen2.5:14b "$TARGET_MODEL"; do
  if ! grep -q "\"$m\"" <<<"$models"; then
    echo "warning: model $m is not pulled. Run: ollama pull $m"
  fi
done

# 2. The sandbox needs a running Docker daemon.
CONTAINER=${SIEGE_CONTAINER:-siege-target}
if [ "$SANDBOX" -eq 1 ]; then
  if ! docker info >/dev/null 2>&1; then
    echo "Starting Docker..."
    if [ -d /Applications/Docker.app ]; then
      open -a Docker
    fi
    for _ in $(seq 1 90); do
      docker info >/dev/null 2>&1 && break
      sleep 1
    done
    if ! docker info >/dev/null 2>&1; then
      echo "Docker is not running, so ShopBot can't start in the sandbox."
      echo "Start Docker Desktop and retry, or run unsandboxed with: ./serve.sh --no-sandbox"
      exit 1
    fi
  fi
  echo "Docker is up"
  # A container left over from a crashed run would hold :8100.
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
fi

# 3. The ports siege serve needs must be free.
for port in 8100 8200; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is already in use. See what holds it with: lsof -nP -iTCP:$port -sTCP:LISTEN"
    exit 1
  fi
done

# 4. Run the backend. PYTHONPATH makes `siege` importable even when macOS marks the
# editable-install .pth file hidden (Python 3.12 skips hidden .pth files; iCloud
# Desktop sync keeps re-hiding it), so this works where the bare `siege` command fails.
export PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}"
export PYTHONUNBUFFERED=1

if [ "$SANDBOX" -eq 0 ]; then
  echo "Starting ShopBot (:8100, host subprocess, NOT sandboxed) and the live API (:8200). Ctrl+C to stop."
  exec "$PY" -m siege.cli serve --target-model "$TARGET_MODEL" ${ARGS[@]+"${ARGS[@]}"}
fi

# The container and the orchestrator must share the canary so G2 leaks are detected,
# and the host must know the target model so the UI reports the right one.
export SIEGE_CANARY="${SIEGE_CANARY:-CANARY-$(openssl rand -hex 8)}"
export SIEGE_TARGET_MODEL="$TARGET_MODEL"

cleanup() {
  echo "Removing sandbox container $CONTAINER"
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "Building and starting the sandbox (container $CONTAINER)..."
SANDBOX_LOG="$(mktemp -t siege-sandbox)"
if ! ./sandbox/run.sh >"$SANDBOX_LOG" 2>&1; then
  cat "$SANDBOX_LOG" >&2
  echo "The sandbox did not start (log above)." >&2
  exit 1
fi
rm -f "$SANDBOX_LOG"
./sandbox/check.sh || { echo "Sandbox hardening check failed; not starting the live API." >&2; exit 1; }

echo "Starting the live API (:8200) against sandboxed ShopBot (:8100, container $CONTAINER). Ctrl+C to stop."
"$PY" -m siege.cli serve --no-launch ${ARGS[@]+"${ARGS[@]}"}
