#!/usr/bin/env bash
set -euo pipefail

output=${1:?output directory required}
mkdir -p "$output"
tar -czf "$output/web.tgz" -C client/dist user admin
# Stable input hashes allow frontend-only releases to reuse the running API.
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -czf "$output/api.tgz" \
  package.json pnpm-lock.yaml pnpm-workspace.yaml client/package.json \
  server/package.json server/prisma.config.ts server/prisma server/templates server/dist scripts
(cd "$output" && sha256sum web.tgz api.tgz > SHA256SUMS)
