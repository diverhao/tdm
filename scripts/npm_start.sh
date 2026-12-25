#!/bin/bash
# Support existing launch scripts that stage resources after tsc and webpack.
set -e
cd "${1:-$(dirname "$0")/..}"
exec node scripts/copy-assets.cjs
