// Makes the pictures of the weekly post and saves them as JPEGs in facebook-img/:
//   - the generated picture for each Page (facebook-card.js), and
//   - the flyer of each event that week (from events-img/), padded with plain bars to Instagram's 4:5 shape so a swipe post never crops one.
//   node facebook-pictures.mjs make  [dir]   Make whatever is missing or out of date.
//   node facebook-pictures.mjs check [dir]   Only count it (todo=N in GITHUB_OUTPUT), so a run with nothing to do never installs a browser.
// For every DRAFT week with something to post (an event or a holiday) the flyers are brought up to date (FacebookLib.syncExtras: each event's flyer, in
// date order, except ones a person took off; never one a person added). Then every generated picture that is missing, or out of date because the
// calendar was read again (picturesStale), is made again. A picture a person chose is never touched. An APPROVED week only gets what is missing.
// Run by facebook-weekly.yml right after the Saturday draft, and by the "pictures" job when the phone taps Refresh Calendar.
// Env: FB_CHROME (path to Chrome; default: the browser that comes with Playwright), FB_PLAYWRIGHT (path to a playwright or playwright-core
// package; default: playwright-core from node_modules), FB_NOW (ISO time, for tests).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';

const [mode, dirArg] = process.argv.slice(2);
if (mode !== 'make' && mode !== 'check') { console.error('Usage: facebook-pictures.mjs make|check [dir]'); process.exit(2); }
const dir = path.resolve(dirArg || '.');
const here = (f) => path.join(dir, f);
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(here('events-lib.js'), 'utf8'), { filename: 'events-lib.js' });
const require = createRequire(import.meta.url);
require(here('holidays-lib.js'));
const FB = require(here('facebook-lib.js'));
const Card = require(here('facebook-card.js'));
const now = process.env.FB_NOW ? new Date(process.env.FB_NOW) : new Date();
const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(here(f), 'utf8')); } catch { return fallback; } };

const d = readJson('facebook.json', null);
const output = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); console.log(`${k}=${v}`); };
if (!d || !d.weeks) { console.log('No facebook.json yet. No pictures to make.'); if (mode === 'check') output('todo', 0); process.exit(0); }
const events = globalThis.EventsLib.cleanData(readJson('events.json', { events: [] })).events;
const holidays = readJson('holidays.json', {});
const logoFile = here('home-logo.png');
const logo = fs.existsSync(logoFile) ? 'data:image/png;base64,' + fs.readFileSync(logoFile).toString('base64') : '';

let browser = null, made = 0, failed = false;
async function open() {
  if (!browser) {
    const { chromium } = require(process.env.FB_PLAYWRIGHT || 'playwright-core');
    browser = await chromium.launch(process.env.FB_CHROME ? { executablePath: process.env.FB_CHROME } : {});
  }
  return browser.newPage({ viewport: { width: 1080, height: 1350 } });
}
async function save(page, file) {
  const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
}
async function shootCard(html, file) {
  const page = await open();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    const over = await page.evaluate(() => document.documentElement.scrollHeight > 1350 || document.documentElement.scrollWidth > 1080);
    if (over) throw new Error('the picture does not fit its frame');
    await save(page, file);
  } finally { await page.close(); }
}
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
/* A flyer on a plain dark 4:5 page, the whole flyer showing (never cropped). */
async function shootFlyer(src, file) {
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!MIME[ext] || !fs.existsSync(here(src))) throw new Error(`the flyer ${src} is missing or is not a picture`);
  const url = `data:${MIME[ext]};base64,` + fs.readFileSync(here(src)).toString('base64');
  const page = await open();
  try {
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;width:1080px;height:1350px;background:#1a1a1a"><img src="${url}" style="display:block;width:1080px;height:1350px;object-fit:contain"></body></html>`, { waitUntil: 'load' });
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await save(page, file);
  } finally { await page.close(); }
}

// What each draft or approved week needs.
const plans = [];
for (const k of Object.keys(d.weeks).sort()) {
  const wk = d.weeks[k];
  if (!['draft', 'approved'].includes(wk.status) || !FB.itemCount(wk)) continue;
  const list = FB.eventsForWeek(events, k, now);
  let sync = null;
  if (wk.status === 'draft' && (wk.extras === undefined || wk.picturesStale)) sync = FB.syncExtras(k, wk, list);
  const extras = sync ? sync.extras : FB.extrasOf(wk);
  const pics = FB.picturesOf(k, wk), stale = !!wk.picturesStale;
  const cards = FB.TARGETS.filter((t) => pics[t.key].src === 'default' && (stale || !fs.existsSync(here(pics[t.key].path)))).map((t) => ({ t, path: pics[t.key].path }));
  const flyers = extras.filter((x) => x.src === 'calendar' && (stale || !fs.existsSync(here(x.path))));
  plans.push({ k, wk, list, sync, extras, pics, cards, flyers });
}
const todo = plans.reduce((n, p) => n + p.cards.length + p.flyers.length + (p.sync && JSON.stringify([p.sync.extras, p.sync.removed, p.sync.leftOut]) !== JSON.stringify([FB.extrasOf(p.wk), p.wk.removed || [], p.wk.leftOut || []]) ? 1 : 0), 0);
if (mode === 'check') { output('todo', todo); process.exit(0); }

let changed = false;
for (const p of plans) {
  const { k, wk } = p;
  let ok = true;
  for (const c of p.cards) {
    try {
      await shootCard(Card.cardHtml({ theme: c.t.key, weekStart: k, events: p.list, holidays, logo }), here(c.path));
      made++; console.log(`Week of ${k}: made the ${c.t.name} picture (${p.list.length} event${p.list.length === 1 ? '' : 's'}).`);
    } catch (e) { ok = false; failed = true; console.error(`Week of ${k}: could not make the ${c.t.name} picture: ${e instanceof Error ? e.message : 'failed'}`); }
  }
  for (const x of p.flyers) {
    try { await shootFlyer(x.img, here(x.path)); made++; console.log(`Week of ${k}: made the flyer picture for ${x.title}.`); }
    catch (e) { ok = false; failed = true; console.error(`Week of ${k}: could not make the flyer picture for ${x.title}: ${e instanceof Error ? e.message : 'failed'}`); }
  }
  if (p.sync) { wk.extras = p.sync.extras; wk.removed = p.sync.removed; wk.leftOut = p.sync.leftOut; changed = true; }
  if (ok) { wk.pictures = p.pics; if (wk.picturesStale) delete wk.picturesStale; changed = true; }
}
if (browser) await browser.close();
if (changed) { d.updated = now.toISOString(); fs.writeFileSync(here('facebook.json'), JSON.stringify(d, null, 1) + '\n'); }
console.log(made ? `Made ${made} picture${made === 1 ? '' : 's'}.` : 'All pictures are up to date.');
process.exitCode = failed ? 1 : 0;
