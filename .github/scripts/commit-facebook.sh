#!/bin/bash
# Commit facebook.json and the pictures in facebook-img/ (if anything changed) and push to main, retrying if someone else pushed first. Usage: commit-facebook.sh "message"
set -e
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add facebook.json
[ -d facebook-img ] && git add facebook-img
if git diff --cached --quiet; then echo "facebook.json and the pictures are unchanged."; exit 0; fi
git commit -q -m "$1"
for i in 1 2 3 4; do git pull --rebase -q origin main && git push -q origin HEAD:main && exit 0 || sleep 5; done
echo "Could not push facebook.json" >&2; exit 1
