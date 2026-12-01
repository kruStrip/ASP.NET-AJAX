#!/usr/bin/env bash
# Recreates the isolated demo database and restarts the demo app so migrations + demo seed run again.
# ONLY touches the local Docker container «muzloto-demo-pg» (port 55433, database muzloto_demo).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

echo "== dropping and recreating muzloto_demo =="
docker exec muzloto-demo-pg psql -U muzloto -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS muzloto_demo WITH (FORCE);" \
  -c "CREATE DATABASE muzloto_demo OWNER muzloto;"

echo "== restarting the demo app =="
pkill -f "MuzLoto.Web" 2>/dev/null || true
sleep 2
source /tmp/opencode/demo-env.sh
nohup dotnet run --project src/MuzLoto.Web/MuzLoto.Web.csproj --no-launch-profile > /tmp/opencode/app.log 2>&1 &

for i in $(seq 1 60); do
  if curl -fsS -o /dev/null http://localhost:5080/health; then echo "app is up after ${i}s"; exit 0; fi
  sleep 1
done
echo "app did not start; see /tmp/opencode/app.log" >&2
exit 1
