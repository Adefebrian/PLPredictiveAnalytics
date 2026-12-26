#!/bin/zsh
# Lets the paused ablation run go on once the leakage run has ended, so that only three threads work at a time.
# Usage: zsh audit/scripts/00-one-at-a-time.sh <pid still running> <pid paused> <its paused child>
while kill -0 $1 2>/dev/null; do sleep 2; done
kill -CONT $3 $2 2>/dev/null
while kill -0 $2 2>/dev/null; do sleep 2; done
