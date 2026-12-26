#!/bin/zsh
# Start chances of 2019/20 on (learned on seasons before 2019) and the races for most goals and assists, man by man.
set -e
E=${CARGO_TARGET_DIR:-/private/tmp/claude-501/s/512298988283/scratchpad/target}/release/engine
export ENGINE_THREADS=3
AUDIT_STARTS=$PWD/results/dumps/starts.csv nice $E audit-starts >/dev/null 2>&1
O=$PWD/results/dumps/races.csv
[[ -e $O ]] && { echo "$O exists; move it away first"; exit 1; }
echo "what,group,season,stamp,now,expected,got,p,top,ahead" > $O
AUDIT_RACES=$O nice $E races >/dev/null 2>&1
