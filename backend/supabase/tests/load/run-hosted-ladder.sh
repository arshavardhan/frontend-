#!/usr/bin/env bash
# Increasing-concurrency Realtime load ladder against a STAGING project.
# Stays within Pro (spend cap on) limits: 500 concurrent connections, 500 msg/s.
# Requires SUPABASE_URL, SUPABASE_ANON_KEY, LOAD_ACCOUNTS_FILE (see LOAD_TESTING.md).
set -euo pipefail
cd "$(dirname "$0")/.."
out="load/results/hosted-$(date +%Y%m%d-%H%M).log"
for n in 25 50 100 200 400; do
  echo "== distributed $n ==" | tee -a "$out"
  CONNECTIONS=$n SCENARIO=distributed DURATION_S=60 SEND_INTERVAL_MS=20000 node load/realtime-load.mjs | tee -a "$out"
done
for n in 100 200 400; do
  echo "== busy channel $n (20 senders) ==" | tee -a "$out"
  CONNECTIONS=$n SCENARIO=busy SENDERS=20 DURATION_S=60 SEND_INTERVAL_MS=10000 node load/realtime-load.mjs | tee -a "$out"
  echo "== announcement $n ==" | tee -a "$out"
  CONNECTIONS=$n SCENARIO=announcement ANNOUNCEMENTS=3 DURATION_S=30 node load/realtime-load.mjs | tee -a "$out"
done
echo "Results: $out"
