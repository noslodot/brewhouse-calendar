// The weekly Facebook post, run by .github/workflows/facebook-weekly.yml (and by the tests).
// The rhythm: Saturday 5 PM Pacific a draft for the COMING week is written and emailed; a person approves it on the phone; Sunday 10 AM it posts.
//   node facebook-weekly.mjs draft [dir]   From Saturday 5 PM Pacific: write the coming week's draft into facebook.json (if there is none yet).
//   node facebook-weekly.mjs notify [dir]  Email that draft to whoever approves it (once per week), if the email settings exist.
//   node facebook-weekly.mjs claim [dir]   Find an APPROVED week whose posting time (Sunday 10 AM before it) has come: flip it to "posting" (one winner only).
//   node facebook-weekly.mjs send  [dir]   Post the saved text and the Page's picture to BOTH Facebook Pages and BOTH Instagram accounts, then record posted (or the reason it failed).
// (The pictures themselves are made by facebook-pictures.mjs. A person can replace either one on the phone screen.)
// facebook.json is the only state: { settings: { link }, weeks: { "2026-12-14": { status, message, eventCount, fbPostId, lastError, createdAt, approvedAt, postedAt, notifiedAt,
//   pictures: { brew: { src: 'default'|'custom', path }, coll: {...} }, picturesStale, results: { 'brew-fb': { id }, 'brew-ig': { id }, 'coll-fb': {...}, 'coll-ig': {...} } } } }
// status: draft (waiting for a person) | approved (waiting for Sunday 10 AM) | posting | posted | skipped. NOTHING is posted unless a person approved it.
// results remembers each of the four posts that already went out, so a retry after a partial failure sends only what is missing (never twice).
// Env, for each Page (BREWHOUSE and COLLECTIVE): FACEBOOK_<PAGE>_PAGE_ID and INSTAGRAM_<PAGE>_ID (GitHub variables), FACEBOOK_<PAGE>_PAGE_TOKEN (GitHub secret; never printed).
// Also FACEBOOK_GRAPH_VERSION.
// Email (all three, or no email is sent): GMAIL_APP_PASSWORD (secret), FACEBOOK_MAIL_FROM (variable: the Gmail address that sends; it is also the login)
// and FACEBOOK_DRAFT_TO (variable: who approves; a comma-separated list is fine). Sent through smtp.gmail.com with an app password.
// The addresses live only in GitHub's settings, never in this public repo. For tests: FB_NOW (ISO time), FB_WEEK, FB_GRAPH_BASE, FB_IMAGE_BASE, FB_IMAGE_TRIES, FB_IMAGE_WAIT_MS, FB_IG_POLLS, FB_IG_POLL_MS, FB_APP_URL, FB_SMTP_HOST, FB_SMTP_PORT, FB_SMTP_PLAIN=1.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import { sendMail, validAddress } from './smtp.mjs';

const [mode, dirArg] = process.argv.slice(2);
const dir = path.resolve(dirArg || '.');
const here = (f) => path.join(dir, f);
const MAX = 5000;

// The phone pages and this job share one set of libraries, so the post reads the same everywhere.
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(here('events-lib.js'), 'utf8'), { filename: 'events-lib.js' });
const req = createRequire(import.meta.url);
req(here('holidays-lib.js'));
const FB = req(here('facebook-lib.js'));

const now = process.env.FB_NOW ? new Date(process.env.FB_NOW) : new Date();
const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(here(f), 'utf8')); } catch { return fallback; } };
function load() {
  const d = readJson('facebook.json', null);
  const out = d && typeof d === 'object' ? d : {};
  if (!out.settings || typeof out.settings !== 'object') out.settings = { link: '' };
  if (!out.weeks || typeof out.weeks !== 'object') out.weeks = {};
  return out;
}
const save = (d) => { d.updated = now.toISOString(); fs.writeFileSync(here('facebook.json'), JSON.stringify(d, null, 1) + '\n'); };
const output = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); console.log(`${k}=${v}`); };

if (mode === 'draft') {
  const d = load();
  const w = FB.weekInfo(now);
  if (!FB.draftDue(now)) { console.log(`Drafts are written from Saturday 5:00 PM Pacific (it is ${w.today} ${w.time}): no draft yet.`); process.exit(0); }
  if (d.weeks[w.weekStart]) { console.log(`Week of ${w.weekStart} already has a draft or a record (${d.weeks[w.weekStart].status}). Nothing to do.`); process.exit(0); }
  const made = FB.makeWeek(readJson('events.json', { events: [] }), now, d.settings.link || FB.DEFAULT_LINK, readJson('holidays.json', {}));
  const items = FB.itemCount(made);
  d.weeks[w.weekStart] = { status: items ? 'draft' : 'skipped', message: made.message, eventCount: made.eventCount, noticeCount: made.noticeCount, fbPostId: null, lastError: null, createdAt: now.toISOString(), approvedAt: null, postedAt: null };
  save(d);
  console.log(`Week of ${w.weekStart}: ${items ? `draft written (${made.eventCount} events, ${made.noticeCount} holiday notices)` : 'nothing on the calendar, recorded as skipped'}.`);
} else if (mode === 'claim') {
  const d = load();
  let picked = null, changed = false;
  for (const k of Object.keys(d.weeks).sort()) {
    const wk = d.weeks[k];
    if (wk.status !== 'approved') continue;
    if (FB.weekOver(k, now)) { wk.status = 'skipped'; wk.lastError = 'The week was over before the approved post could go out, so it was not posted.'; changed = true; continue; }
    if (!FB.postDue(k, now)) continue;
    picked = k; break;
  }
  if (!picked) { if (changed) save(d); console.log('No approved post is due. Nothing posted.'); output('go', 'false'); process.exit(0); }
  const wk = d.weeks[picked], text = String(wk.message || '').trim(), limit = Math.min(MAX, FB.IG_MAX);
  const refuse = (why) => { wk.status = 'draft'; wk.lastError = why; save(d); console.log(why); output('go', 'false'); process.exit(0); };
  if (!text) refuse('There is nothing to post.');
  const longest = Math.max(...FB.TARGETS.map((t) => FB.forPage(text, t.key, readJson('holidays.json', {}), d.settings.link || FB.DEFAULT_LINK).length));
  if (longest > limit) refuse(`The post is too long for Instagram (${longest} characters; the limit is ${limit}).`);
  if (wk.picturesStale || FB.TARGETS.some((t) => FB.pictureList(picked, wk, t.key).some((f) => !fs.existsSync(here(f))))) refuse('The pictures are not ready yet. Wait a minute, then approve again.');
  wk.status = 'posting'; wk.lastError = null;
  save(d);
  output('go', 'true'); output('week', picked);
} else if (mode === 'send') {
  const d = load();
  const key = process.env.FB_WEEK && d.weeks[process.env.FB_WEEK] ? process.env.FB_WEEK : Object.keys(d.weeks).sort().find((k) => d.weeks[k].status === 'posting');
  const wk = key && d.weeks[key];
  if (!wk || wk.status !== 'posting') { console.log('Nothing claimed. Not posting.'); process.exit(0); }
  const get = (n) => String(process.env[n] || '').trim();
  const conf = {}, missing = [];
  for (const t of FB.TARGETS) {
    conf[t.key] = { pageId: get(`FACEBOOK_${t.env}_PAGE_ID`), token: get(`FACEBOOK_${t.env}_PAGE_TOKEN`), igId: get(`INSTAGRAM_${t.env}_ID`) };
    if (!conf[t.key].pageId) missing.push(`FACEBOOK_${t.env}_PAGE_ID`);
    if (!conf[t.key].token) missing.push(`FACEBOOK_${t.env}_PAGE_TOKEN`);
    if (!conf[t.key].igId) missing.push(`INSTAGRAM_${t.env}_ID`);
  }
  if (missing.length) {
    wk.status = 'draft'; wk.lastError = `Facebook and Instagram are not fully connected yet (${missing.length} setting${missing.length === 1 ? ' is' : 's are'} missing). Ask Todd to finish the setup.`;
    save(d); console.log(`Not connected. Missing GitHub settings: ${missing.join(', ')}. Draft kept.`); process.exit(0);
  }
  const secrets = FB.TARGETS.map((t) => conf[t.key].token);
  const scrub = (m) => secrets.reduce((a, tk) => a.split(tk).join('***'), String(m));
  const base = process.env.FB_GRAPH_BASE || 'https://graph.facebook.com';
  const version = process.env.FACEBOOK_GRAPH_VERSION || 'v27.0';
  const imageBase = (process.env.FB_IMAGE_BASE || (process.env.GITHUB_REPOSITORY ? `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/main` : '')).replace(/\/+$/, '');
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const holidays = readJson('holidays.json', {}), link = d.settings.link || FB.DEFAULT_LINK;
  // Facebook's own error text never echoes a token; the code is what to look up (190 = the token expired).
  const refused = (what, r, body) => { const e = body.error || {}; return new Error(`${what} refused${e.code ? ` (code ${e.code}${e.error_subcode ? '/' + e.error_subcode : ''})` : ` (HTTP ${r.status})`}${e.message ? ': ' + e.message : ''}`); };
  async function call(what, urlPath, params, token) {
    const r = await fetch(`${base}/${version}/${urlPath}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, access_token: token }), signal: AbortSignal.timeout(30000) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !(body.id || body.post_id)) throw refused(what, r, body);
    return body;
  }
  // The pictures have to be reachable by Facebook and Instagram before either is asked to fetch them.
  async function pictureOnline(url) {
    const tries = Number(process.env.FB_IMAGE_TRIES) || 6, wait = process.env.FB_IMAGE_WAIT_MS === undefined ? 10000 : Number(process.env.FB_IMAGE_WAIT_MS);
    for (let i = 0; i < tries; i++) {
      try { const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) }); if (r.ok) return true; } catch { /* try again */ }
      if (i < tries - 1) await sleep(wait);
    }
    return false;
  }
  // Instagram prepares each picture (or the whole swipe post) in the background; wait until it says FINISHED.
  async function ready(c, id) {
    const polls = Number(process.env.FB_IG_POLLS) || 20, every = process.env.FB_IG_POLL_MS === undefined ? 3000 : Number(process.env.FB_IG_POLL_MS);
    let state = '';
    for (let i = 0; i < polls; i++) {
      const r = await fetch(`${base}/${version}/${encodeURIComponent(id)}?fields=status_code`, { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(20000) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw refused('Instagram picture check', r, b);
      state = b.status_code || '';
      if (state === 'FINISHED') return;
      if (state === 'ERROR' || state === 'EXPIRED') throw new Error(`Instagram could not use the picture (${state.toLowerCase()})`);
      if (i < polls - 1) await sleep(every);
    }
    throw new Error('Instagram was still preparing the picture when we stopped waiting');
  }
  const ig = (c) => encodeURIComponent(c.igId);
  // One picture: a plain post. Several: a swipe post (a carousel) made of one hidden item per picture. Nothing goes public until the last call.
  async function instagram(c, urls, text) {
    let made;
    if (urls.length === 1) {
      made = await call('Instagram picture upload', `${ig(c)}/media`, { image_url: urls[0], caption: text }, c.token);
      await ready(c, made.id);
    } else {
      const kids = [];
      for (const u of urls) { const k = await call('Instagram picture upload', `${ig(c)}/media`, { image_url: u, is_carousel_item: 'true' }, c.token); await ready(c, k.id); kids.push(k.id); }
      made = await call('Instagram swipe post', `${ig(c)}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption: text }, c.token);
      await ready(c, made.id);
    }
    return call('Instagram post', `${ig(c)}/media_publish`, { creation_id: made.id }, c.token);
  }
  // Facebook: one picture is a photo post; several are uploaded hidden, then attached to one post.
  async function facebook(c, urls, text) {
    const page = encodeURIComponent(c.pageId);
    if (urls.length === 1) return call('Facebook photo post', `${page}/photos`, { url: urls[0], message: text }, c.token);
    const ids = [];
    for (const u of urls) ids.push((await call('Facebook photo upload', `${page}/photos`, { url: u, published: 'false' }, c.token)).id);
    return call('Facebook post', `${page}/feed`, { message: text, attached_media: JSON.stringify(ids.map((id) => ({ media_fbid: id }))) }, c.token);
  }

  wk.results = wk.results && typeof wk.results === 'object' ? wk.results : {};
  const errors = [];
  for (const t of FB.TARGETS) {
    const c = conf[t.key], text = FB.forPage(String(wk.message).trim(), t.key, holidays, link);
    const urls = FB.pictureList(key, wk, t.key).map((f) => `${imageBase}/${f}`);
    if (wk.results[`${t.key}-fb`] && wk.results[`${t.key}-ig`]) continue;
    let online = !!imageBase;
    for (const u of urls) if (online && !(await pictureOnline(u))) online = false;
    if (!online) { errors.push(`${t.name}: the picture is not online yet`); continue; }
    if (!wk.results[`${t.key}-fb`]) {
      try { const b = await facebook(c, urls, text); wk.results[`${t.key}-fb`] = { id: b.post_id || b.id }; save(d); console.log(`${t.name}: posted to Facebook (${b.post_id || b.id}).`); }
      catch (e) { errors.push(`${t.name} on Facebook: ${scrub(e instanceof Error ? e.message : 'failed')}`); }
    }
    if (!wk.results[`${t.key}-ig`]) {
      try { const b = await instagram(c, urls, text); wk.results[`${t.key}-ig`] = { id: b.id }; save(d); console.log(`${t.name}: posted to Instagram (${b.id}).`); }
      catch (e) { errors.push(`${t.name} on Instagram: ${scrub(e instanceof Error ? e.message : 'failed')}`); }
    }
  }
  const all = FB.TARGETS.every((t) => wk.results[`${t.key}-fb`] && wk.results[`${t.key}-ig`]);
  if (all) {
    wk.status = 'posted'; wk.postedAt = now.toISOString(); wk.lastError = null;
    wk.fbPostId = FB.TARGETS.map((t) => wk.results[`${t.key}-fb`].id)[0];
    save(d); console.log('Posted to both Pages and both Instagram accounts.');
  } else {
    // Back to a draft with the reasons. What already went out is remembered, so approving again sends only what is missing.
    wk.status = 'draft'; wk.lastError = errors.join(' | ').slice(0, 700) || 'The post failed.';
    save(d); console.error(wk.lastError); process.exitCode = 1;
  }
} else if (mode === 'notify') {
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''), from = String(process.env.FACEBOOK_MAIL_FROM || '').trim();
  const to = String(process.env.FACEBOOK_DRAFT_TO || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!pass || !from || !to.length) { console.log('Approval email is not set up (needs GMAIL_APP_PASSWORD, FACEBOOK_MAIL_FROM and FACEBOOK_DRAFT_TO). No email sent.'); process.exit(0); }
  if (![from, ...to].every(validAddress)) { console.error('Approval email NOT sent: FACEBOOK_MAIL_FROM or FACEBOOK_DRAFT_TO is not a plain email address.'); process.exit(1); }
  const d = load();
  const ws = FB.weekInfo(now).weekStart, wk = d.weeks[ws];
  if (!FB.draftDue(now)) { console.log('Drafts are emailed from Saturday 5:00 PM Pacific. Nothing to email yet.'); process.exit(0); }
  if (!wk || wk.status !== 'draft' || wk.notifiedAt) { console.log(`Nothing to email for the week of ${ws} (${wk ? (wk.notifiedAt ? 'already emailed' : wk.status) : 'no draft'}).`); process.exit(0); }
  const app = process.env.FB_APP_URL || (process.env.GITHUB_REPOSITORY ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0]}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/` : '') + 'facebook-manage.html';
  const label = FB.weekLabel(ws);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = wk.eventCount || 0;
  const when = FB.postWhen(ws);
  const text = `The Facebook post for the week of ${label} is ready for you to look at. It lists ${n} event${n === 1 ? '' : 's'}${wk.noticeCount ? ' and the holiday hours' : ''} from the McMillin Farm calendar.\n\nNOTHING HAS BEEN POSTED. If you approve it, it goes to the Brewhouse and Collective Facebook Pages and Instagram accounts by itself on ${when}, each with its own picture. You can look at the pictures, or swap either one, on the same screen.\n\nTo read it, change it, approve it or skip it, open this on your phone:\n${app}\n\nHere is what it says:\n\n----\n${wk.message}\n----\n\nIf you do not want to post this week, open the link and tap "Skip this week", or just do nothing: nothing posts unless you approve it.\n`;
  const html = `<p>The Facebook post for the week of <b>${esc(label)}</b> is ready for you to look at. It lists ${n} event${n === 1 ? '' : 's'}${wk.noticeCount ? ' and the holiday hours' : ''} from the McMillin Farm calendar.</p>` +
    `<p><b>Nothing has been posted.</b> If you approve it, it goes to the Brewhouse and Collective Facebook Pages and Instagram accounts by itself on <b>${esc(when)}</b>, each with its own picture. You can look at the pictures, or swap either one, on the same screen.</p>` +
    `<p><a href="${esc(app)}" style="display:inline-block;background:#8f2418;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:10px">Review and approve</a></p>` +
    `<p>Here is what it says:</p><pre style="white-space:pre-wrap;font:inherit;border-left:3px solid #8f2418;padding:4px 0 4px 12px;margin:0 0 14px">${esc(wk.message)}</pre>` +
    `<p style="color:#6f655e;font-size:14px">If you do not want to post this week, open the link and tap &ldquo;Skip this week&rdquo;, or just do nothing: nothing posts unless you approve it.</p>`;
  try {
    await sendMail({
      host: process.env.FB_SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.FB_SMTP_PORT) || 465, plain: process.env.FB_SMTP_PLAIN === '1',
      user: from, pass, from, fromName: 'McMillin Farm Facebook post', to,
      subject: `Facebook post to approve: week of ${label} (posts ${when} once you approve it)`, text, html, now,
    });
    wk.notifiedAt = now.toISOString(); save(d); console.log(`Approval email sent for the week of ${ws}.`);
  } catch (e) { console.error(`Approval email NOT sent: ${e instanceof Error ? e.message : 'failed'}. It will be tried again on the next run.`); process.exitCode = 1; }
} else {
  console.error('Usage: facebook-weekly.mjs draft|notify|claim|send [dir]'); process.exit(2);
}
