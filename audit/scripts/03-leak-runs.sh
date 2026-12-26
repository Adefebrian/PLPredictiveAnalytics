#!/bin/zsh
# The whole walk-forward run again with everything dated from a cut day on destroyed or removed.
# Peek runs switch on a deliberate leak of one day (the match day itself) to show the test can see one.
set -e
E=${CARGO_TARGET_DIR:-/private/tmp/claude-501/s/512298988283/scratchpad/target}/release/engine
export ENGINE_THREADS=3
for c in 2014-12-20 2019-04-06 2022-10-29 2025-12-27 2026-10-31; do AUDIT_CUT=$c nice $E audit dump release cut-$c 2>/dev/null; done
AUDIT_PEEK=1 nice $E audit dump release peek 2>/dev/null
AUDIT_PEEK=1 AUDIT_CUT=2022-10-29 nice $E audit dump release peek-cut-2022-10-29 2>/dev/null
nice $E audit values 2>/dev/null
nice $E audit replays release 4000 2>/dev/null
nice $E audit replays open 4000 2>/dev/null
