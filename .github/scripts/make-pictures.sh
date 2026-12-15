#!/bin/bash
# Make the Facebook and Instagram pictures if any are missing or out of date. Installs the picture maker only when there is work to do.
# Used by facebook-weekly.yml (after the Saturday draft) and facebook-pictures.yml (when the phone taps Refresh Calendar).
set -e
node .github/scripts/facebook-pictures.mjs check . > /tmp/pictures-check.txt
cat /tmp/pictures-check.txt
if grep -q '^todo=0$' /tmp/pictures-check.txt; then exit 0; fi
PW="$RUNNER_TEMP/pw"
npm install --no-save --no-audit --no-fund --prefix "$PW" playwright-core@1.63.0 > /dev/null
FB_PLAYWRIGHT="$PW/node_modules/playwright-core" FB_CHROME="$(command -v google-chrome || command -v google-chrome-stable)" node .github/scripts/facebook-pictures.mjs make .
