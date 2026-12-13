# McMillin Farm Brewhouse: events calendar and weekly Facebook post

**Status: TRIAL COPY (built 2026-12-13).** The live calendar is still the one in `noslodot/brewhouse-taplist`.
Nothing that visitors see reads from here yet. A sync job copies the live `events.json` and photos here every 30 minutes,
so this copy always shows what Matt has entered.

## What this is for
- The events page (`events.html`, embedded on mcmillincollective.com and mcmillinbrew.com) and the phone screens that edit it.
- The weekly Facebook post: **Saturday 5 PM Pacific** a draft of the coming Monday-to-Sunday week is written and emailed;
  a person approves it on the phone; **Sunday 10 AM Pacific** an approved post goes to the Facebook Page. Nothing is ever posted without an approval.
- **Why it is its own repository:** a GitHub access key can be limited to one repository, not to one file. Anyone who only needs
  the calendar (or the Facebook approval) gets a key for THIS repository and cannot touch the tap list or the home video.

## Phone screens (staff)
`manage.html` is the home page (Events, Facebook post, Setup). Setup stores the key in the phone's browser under `calendar.cfg`
(not `taplist.cfg`: both sites share one web address, so they need separate names).

## Files
| File | What it is |
|---|---|
| `events.html`, `events-lib.js` | The public events page and its shared code (`?embed=1`, `?theme=collective`). |
| `events-manage.html`, `events-manager.js`, `events-preview.html` | The phone screens for adding and editing events. |
| `facebook-manage.html`, `facebook-manager.js`, `facebook-lib.js` | The Facebook post screen, and the timing and wording rules shared with the weekly job. |
| `.github/workflows/facebook-weekly.yml`, `.github/scripts/facebook-weekly.mjs`, `smtp.mjs`, `commit-facebook.sh` | The weekly job: draft, email, claim, post. |
| `.github/workflows/sync-from-taplist.yml`, `.github/scripts/sync-from-taplist.sh` | TRIAL ONLY: copies the live calendar here. Delete at cutover. |
| `events.json`, `events-img/`, `facebook.json` | The data. `facebook.json` holds one record per week: draft, approved, posting, posted or skipped. |

## GitHub settings the weekly job needs (names only; values are never stored here)
- Secrets: `GMAIL_APP_PASSWORD`, `FACEBOOK_PAGE_TOKEN`.
- Variables: `FACEBOOK_MAIL_FROM`, `FACEBOOK_DRAFT_TO`, `FACEBOOK_PAGE_ID`, optional `FACEBOOK_GRAPH_VERSION`.
- **None are set in this trial copy**, so it cannot email anyone or post to Facebook. Drafts are still written.
- To test the schedule by hand: run the workflow with the "now" box set to a time (for example `2026-12-20T01:00:00Z` is a Saturday 5 PM).

## Cutover checklist (when Todd says go; do not do this by accident)
1. Put the secrets and variables above into this repository's Actions settings (Todd types them; they are never pasted into chat or files).
2. Delete `sync-from-taplist.yml` and `sync-from-taplist.sh`. Remove the `noindex` line from `events.html`. Copy the newest `events.json` and `events-img/` from the tap list repository once more.
3. Point the two live sites at the new address: `EVENTS_BASE` in `src/lib/events-feed.ts` (mcmillinbrew) and `src/lib/brewhouse-events.ts` (mcmillincollective), plus the embed address on each events page. Each needs a redeploy.
4. In the tap list repository: remove its events, Facebook and weekly-post files, point the Events button on its home page to this site, and turn off its Monday Facebook workflow.
5. Make a key for each person who needs only the calendar: GitHub, Settings, Developer settings, Fine-grained tokens, this repository only, Contents read and write. Enter it on that person's phone under Setup.

## Tests
Browser tests (about 330 checks in Chromium and WebKit; GitHub, Facebook and Gmail are faked) live outside the repository, in `mcmillinbrew/calendar-tests/`, run with `./run-calendar-tests.sh /path/to/this/folder`.
