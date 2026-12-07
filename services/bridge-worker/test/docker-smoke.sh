#!/usr/bin/env bash
set -euo pipefail

base_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$base_dir"

docker build -t dreamsheep-bridge-worker:local .
docker run --rm dreamsheep-bridge-worker:local node --check src/index.mjs
