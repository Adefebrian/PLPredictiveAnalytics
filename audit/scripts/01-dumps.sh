#!/bin/zsh
# Every walk-forward forecast, and the same with one source or layer switched off. Three cores.
# Usage: zsh audit/scripts/01-dumps.sh   (needs the engine copy built, see README lines in the report)
set -e
E=${CARGO_TARGET_DIR:-/private/tmp/claude-501/s/512298988283/scratchpad/target}/release/engine
export ENGINE_THREADS=3
run() { AUDIT_OFF=$1 nice $E audit dump $2 $3 2>/dev/null; }
run none release base
run none open open-base
for x in nxg usxg sot nxg,usxg nxg,usxg,sot value left openfootball foreign england98; do run $x release off-${x//,/+}; done
for x in fshots; do run $x open open-off-$x; done
