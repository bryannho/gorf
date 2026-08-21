#!/usr/bin/env bash
#
# Production build + TestFlight submit.
#
# Typechecks first because a cloud build takes ~15 minutes and a type error is
# a cheap thing to catch locally. Build number comes from EAS (appVersionSource
# is "remote"), so nothing in git needs bumping between builds — only the
# user-facing version in app.json, and only when you want it to change.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ typecheck"
npx tsc --noEmit

echo "→ build + submit"
npx eas build --platform ios --profile production --auto-submit

echo
echo "Build submitted. Apple processing takes ~5-15 min; you'll get an email"
echo "when it is installable from TestFlight."
