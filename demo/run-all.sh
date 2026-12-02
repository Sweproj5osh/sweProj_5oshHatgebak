#!/usr/bin/env bash
# The five presentation demos with one command; the same as `npm run demo` (demo/run-all.ts finds or starts the database).
cd "$(dirname "$0")/.." && exec npx tsx demo/run-all.ts "$@"
