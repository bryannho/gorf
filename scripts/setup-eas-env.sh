#!/usr/bin/env bash
#
# Pushes the client-side env values from .env up to EAS, so that cloud builds
# see them. .env is gitignored and never uploaded, so without this the built
# app has no Supabase URL and every request fails at runtime.
#
# Only EXPO_PUBLIC_* values belong here — they are bundled into the app and are
# readable by anyone who downloads it. The service-role key must never be added.
#
# Safe to re-run; --force overwrites the existing value.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "error: .env not found" >&2; exit 1; }
set -a; . ./.env; set +a

for var in EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_ANON_KEY; do
  value="${!var:-}"
  [ -n "$value" ] || { echo "error: $var is missing from .env" >&2; exit 1; }
  echo "→ $var"
  npx eas env:create \
    --name "$var" \
    --value "$value" \
    --environment development \
    --environment preview \
    --environment production \
    --type string \
    --visibility plaintext \
    --scope project \
    --force \
    --non-interactive
done

echo
echo "Done. Verify with: npx eas env:list --environment production"
