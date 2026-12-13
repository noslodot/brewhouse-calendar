#!/bin/bash
# TRIAL ONLY. Copies the live calendar (events.json and the photos it points at) from the current tap list site into this repository,
# so this trial copy always shows what Matt has entered. Delete this script and sync-from-taplist.yml when the calendar moves here for real.
set -e
SRC="https://raw.githubusercontent.com/noslodot/brewhouse-taplist/main"
curl -fsS -H 'Cache-Control: no-cache' "$SRC/events.json" -o /tmp/events.json
node -e 'JSON.parse(require("fs").readFileSync("/tmp/events.json","utf8"))'   # refuse anything that is not valid JSON
cp /tmp/events.json events.json
mkdir -p events-img
for p in $(node -e 'const d=JSON.parse(require("fs").readFileSync("events.json","utf8")); for (const e of d.events||[]) if (typeof e.img==="string" && /^events-img\/[A-Za-z0-9._-]+$/.test(e.img)) console.log(e.img)'); do
  [ -f "$p" ] || curl -fsS "$SRC/$p" -o "$p"
done
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add events.json events-img
if git diff --cached --quiet; then echo "Calendar unchanged."; exit 0; fi
git commit -q -m "Trial sync: calendar copied from the tap list site"
for i in 1 2 3 4; do git pull --rebase -q origin main && git push -q origin HEAD:main && { [ -n "$GITHUB_OUTPUT" ] && echo "changed=true" >> "$GITHUB_OUTPUT"; exit 0; } || sleep 5; done
echo "Could not push the calendar copy" >&2; exit 1
