#!/bin/sh
# Overnight tuning sweeps (report only – tuning.ts is never changed). Fixtures × 4 level seeds × 5 missions × 4 bots per point.
set -e
OUT=playtest-report/night
C="--levels fixtures --runs 4 --out $OUT"
npm run -s playtest:sweep -- $C --param aliens.drone.damage --range 1:3:0.5 --rel
npm run -s playtest:sweep -- $C --param aliens.hitChanceNear,aliens.hitChanceFar --range 1:1.8:0.2 --rel
npm run -s playtest:sweep -- $C --param stealth.detectRate --range 1:2.6:0.4 --rel
npm run -s playtest:sweep -- $C --param aliens.countMin,aliens.countMax --range 1:2:0.25 --rel
npm run -s playtest:sweep -- $C --param aliens.drone.visionRange,aliens.brute.visionRange --range 1:1.6:0.15 --rel
echo SWEEPS DONE
