#!/bin/zsh
# 1. The goal model with the running shots-on-target total started again where the source changed what it counts (diagnosis of a fault, not a proposal).
# 2. Match statistics as they would have been published for past Premier League matches, with what came.
set -e
E=${CARGO_TARGET_DIR:-/private/tmp/claude-501/s/512298988283/scratchpad/target}/release/engine
export ENGINE_THREADS=3
AUDIT_OFF=break nice $E audit dump release off-break 2>/dev/null
O=$PWD/results/dumps/match-stats.csv
[[ -e $O ]] && { echo "$O exists; move it away first"; exit 1; }
echo "season,row,club,kind,real,mean,p05,p25,p50,p75,p95,some" > $O
AUDIT_STATS=$O nice $E audit-stats 2>/dev/null
