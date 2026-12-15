# McMillin Farm Brewhouse: events calendar and weekly Facebook post

**Status: TRIAL COPY (built 2026-12-13).** The live calendar is still the one in `noslodot/brewhouse-taplist`.
Nothing that visitors see reads from here yet. A sync job copies the live `events.json` and photos here every 30 minutes,
so this copy always shows what Matt has entered.

## What this is for
- The events page (`events.html`, embedded on mcmillincollective.com and mcmillinbrew.com) and the phone screens that edit it.
- The weekly post: **Saturday 5 PM Pacific** a draft of the coming Monday-to-Sunday week is written and emailed;
  a person approves it on the phone; **Sunday 10 AM Pacific** an approved post goes to **both** Facebook Pages (McMillin Farm Brewhouse and
  McMillin Farm Collective) **and both** linked Instagram accounts (@mcmilinfarmbrewhouse, @mcmillincollective) at once. Same words on all four;
  each Page has its own picture. Nothing is ever posted without an approval.
- **Pictures.** Each Page gets a generated 1080 x 1350 picture (`facebook-card.js`: Brewhouse maroon and gold with the logo, Collective cream and green),
  made by `facebook-pictures.mjs` in headless Chromium right after the Saturday draft, saved as `facebook-img/<week>-brew.jpg` and `-coll.jpg`.
  The approver can tap **Replace picture** on either Page's card and choose a photo: it is shrunk, padded with plain bars if its shape is outside
  Instagram's 4:5 to 1.91:1 range, saved at once as a new file in `facebook-img/`, and recorded in `facebook.json` (`pictures`). **Use for both Pages**
  and **Use the default picture** switch it around. **Refresh Calendar** rereads `events.json`, rewrites the text and remakes the generated pictures
  (a picture a person chose is never remade). Instagram needs a picture at a public web address, so pictures are read from this public repository
  (`raw.githubusercontent.com`); anything uploaded is public.
- **More pictures (up to 10 in all).** After the generated picture come the week's **event flyers**, taken automatically from the calendar (each
  event's `img`, in date order, the same on both Pages), then any the approver adds with **Add more pictures**. Each is padded to 4:5 and saved as
  `facebook-img/<week>-ev-<id>.jpg` (flyers) or `-more-*.jpg` (hers). She can **Remove** or move one **Earlier**; a removed flyer stays removed after
  Refresh Calendar and can be put back. Flyers that do not fit the ten are named on the screen. Facebook gets one post with all the pictures; Instagram gets
  one swipe post (a carousel). Flyers are only added to a week that is still a draft.
- **Holidays.** Regular hours are Wed to Sun, noon to 8 PM, closed Mon and Tue (Brewhouse only; the Collective's post and picture show no hours).
  Thanksgiving, Christmas Eve, Christmas, New Year's Eve and New Year's Day are **closed** when they fall on an open day; Presidents' Day, Valentine's Day,
  St. Patrick's Day, Cinco de Mayo, Mother's Day, Memorial Day, Father's Day, Fourth of July and Labor Day are **open as usual**. On a regular day off a
  holiday gets the greeting only. **Holiday hours** (button in the Events manager, `holidays-manage.html`) lets staff change any holiday to closed,
  limited hours or open as usual and edit its greeting ("Merry Christmas from all of us at McMillin Farm Brewhouse/Collective"). The choices live in
  `holidays.json` (a separate file, because the trial sync overwrites `events.json`); `holidays-lib.js` holds the defaults and the wording rules and is
  shared by the phone screens, the weekly job and the picture maker. A week with holidays and no events still gets a draft.
- **Per-Page wording.** The Brewhouse post links to https://mcmillinbrew.com/events/ and includes "Open Wednesday to Sunday, noon to 8 PM." above the link;
  the Collective post has its own name in the greeting, no hours line, and links to https://mcmillincollective.com/events/. The Collective's text is shown on
  the Facebook screen under "See the Collective post".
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
| `.github/workflows/facebook-weekly.yml`, `.github/scripts/facebook-weekly.mjs`, `smtp.mjs`, `commit-facebook.sh` | The weekly job: draft, make pictures, email, claim, post to both Pages and both Instagram accounts. |
| `facebook-card.js`, `.github/scripts/facebook-pictures.mjs`, `make-pictures.sh`, `.github/workflows/facebook-pictures.yml` | The generated pictures, and the job the phone triggers (by committing `facebook-pictures-request.json`) to remake them. |
| `holidays-lib.js`, `holidays-manage.html`, `holidays-manager.js`, `holidays.json` | Holiday rules and wording, the Holiday hours screen, and its saved choices. |
| `facebook-img/` | The pictures: two generated per week, flyers from the calendar, plus any a person chose. |
| `.github/workflows/sync-from-taplist.yml`, `.github/scripts/sync-from-taplist.sh` | TRIAL ONLY: copies the live calendar here. Delete at cutover. |
| `events.json`, `events-img/`, `facebook.json` | The data. `facebook.json` holds one record per week: draft, approved, posting, posted or skipped. |

## GitHub settings the weekly job needs (names only; values are never stored here)
- Secrets: `GMAIL_APP_PASSWORD`, `FACEBOOK_BREWHOUSE_PAGE_TOKEN`, `FACEBOOK_COLLECTIVE_PAGE_TOKEN` (one Page token each, from `facebook-token-setup/get-page-tokens.py`).
- Variables: `FACEBOOK_MAIL_FROM`, `FACEBOOK_DRAFT_TO`, `FACEBOOK_BREWHOUSE_PAGE_ID`, `FACEBOOK_COLLECTIVE_PAGE_ID`, `INSTAGRAM_BREWHOUSE_ID`, `INSTAGRAM_COLLECTIVE_ID`, optional `FACEBOOK_GRAPH_VERSION` (default `v27.0`).
- All six Facebook/Instagram settings are required: if any is missing the job keeps the draft and says so, and posts nothing.
- A failure on one account is remembered per account (`results` in `facebook.json`), so approving again sends only what is missing and never posts twice.
- **None are set in this trial copy**, so it cannot email anyone or post. Drafts and pictures are still made.
- To test the schedule by hand: run the workflow with the "now" box set to a time (for example `2026-12-20T01:00:00Z` is a Saturday 5 PM).

## Cutover checklist (when Todd says go; do not do this by accident)
1. Put the three secrets and the seven variables above into this repository's Actions settings (Todd types them; they are never pasted into chat or files). Then do one real test post to Instagram and Facebook with Todd's go: Instagram's acceptance of a JPEG at a `raw.githubusercontent.com` address has not been proven yet.
2. Delete `sync-from-taplist.yml` and `sync-from-taplist.sh`. Remove the `noindex` line from `events.html`. Copy the newest `events.json` and `events-img/` from the tap list repository once more.
3. Point the two live sites at the new address: `EVENTS_BASE` in `src/lib/events-feed.ts` (mcmillinbrew) and `src/lib/brewhouse-events.ts` (mcmillincollective), plus the embed address on each events page. Each needs a redeploy.
4. In the tap list repository: remove its events, Facebook and weekly-post files, point the Events button on its home page to this site, and turn off its Monday Facebook workflow.
5. Make a key for each person who needs only the calendar: GitHub, Settings, Developer settings, Fine-grained tokens, this repository only, Contents read and write. Enter it on that person's phone under Setup.

## Tests
Browser tests (about 375 checks in Chromium and WebKit; GitHub, Facebook and Gmail are faked) live outside the repository, in `mcmillinbrew/calendar-tests/`, run with `./run-calendar-tests.sh /path/to/this/folder`.
