#!/usr/bin/env bash
# Despliega la PoC al proyecto remoto usando la Management API de Supabase.
# Requiere SUPABASE_ACCESS_TOKEN y demás secretos en .env.local. No imprime secretos.
set -euo pipefail
cd "$(dirname "$0")/.."
REF=wgcescurupxodreqkovv
set -a; . ./.env.local; set +a
: "${SUPABASE_ACCESS_TOKEN:?Falta SUPABASE_ACCESS_TOKEN en .env.local}"
API=https://api.supabase.com/v1/projects/$REF
step="${1:-all}"

retry() { for i in 1 2 3; do "$@" && return 0; echo "reintento $i…"; sleep 3; done; return 1; }

if [[ $step == all || $step == migrate ]]; then
  echo "== Migración"
  for f in supabase/migrations/*.sql; do
    body=$(python3 -I -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$f")
    code=$(retry curl -sS -o /tmp/claude-1000/s/879364058094/scratchpad/migrate.out -w '%{http_code}' -X POST "$API/database/query" \
      -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H 'Content-Type: application/json' --data-binary "$body")
    echo "$f -> HTTP $code"; [[ $code == 20* ]] || { head -c 600 /tmp/claude-1000/s/879364058094/scratchpad/migrate.out; echo; exit 1; }
  done
fi

if [[ $step == all || $step == secrets ]]; then
  echo "== Secretos de Edge Functions"
  tmp=$(mktemp); chmod 600 "$tmp"
  {
    echo "PAYMENTS_MODE=${PAYMENTS_MODE:-mock}"
    echo "CLAUDE_MODEL=${CLAUDE_MODEL:-claude-haiku-5-5}"
    [[ -n ${ANTHROPIC_API_KEY:-} ]] && echo "ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY"
    [[ -n ${PEY_API_KEY:-} ]] && echo "PEY_API_KEY=$PEY_API_KEY"
    [[ -n ${PEY_WEBHOOK_SECRET:-} ]] && echo "PEY_WEBHOOK_SECRET=$PEY_WEBHOOK_SECRET"
  } > "$tmp"
  retry npx supabase secrets set --project-ref "$REF" --env-file "$tmp" >/dev/null
  rm -f "$tmp"; echo "ok"
fi

if [[ $step == all || $step == functions ]]; then
  echo "== Edge Functions"
  for fn in payments pey-webhook import-catalog; do
    retry npx supabase functions deploy "$fn" --project-ref "$REF" --no-verify-jwt --use-api 2>&1 | tail -1
  done
fi

if [[ $step == all || $step == auth ]]; then
  echo "== Auth URLs"
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X PATCH "$API/config/auth" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
    -H 'Content-Type: application/json' \
    --data '{"site_url":"https://minegocio.anuarbarrera.dev","uri_allow_list":"https://minegocio.anuarbarrera.dev/**,http://localhost:6917/**"}')
  echo "auth config -> HTTP $code"
fi

if [[ $step == all || $step == seed ]]; then
  echo "== Seed"
  SUPABASE_URL=https://$REF.supabase.co npx tsx scripts/seed.ts ${SEED_ARGS:-}
fi
