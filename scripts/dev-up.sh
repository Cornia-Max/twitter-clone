#!/usr/bin/env bash
# Starts the dev server (:3100, wired to the mock) and the mock Claude (:8787) unless they already run.
# Idempotent and safe to call from several shells at once. Logs: .dev/*.log
cd "$(dirname "$0")/.." || exit 1
mkdir -p .dev
exec 9>.dev/lock
flock 9
up() { curl -s -o /dev/null -m "${2:-3}" "$1"; }
wait_for() { for _ in $(seq 60); do up "$1" 20 && return 0; sleep 0.5; done; echo "not responding: $1 (see .dev/*.log)" >&2; return 1; }
up http://localhost:8787/calls || (nohup node scripts/mock-claude.mjs >.dev/mock.log 2>&1 9>&- &)
up http://localhost:3100/bench 20 || (NEXT_PUBLIC_CLAUDE_BASE_URL=http://localhost:8787 NODE_OPTIONS=--max-old-space-size=6144 nohup npx next dev -p 3100 >.dev/next.log 2>&1 9>&- &)
wait_for http://localhost:8787/calls && wait_for http://localhost:3100/bench && echo "up: http://localhost:3100 (mock Claude on :8787)"
