/* Weekly Facebook post: the text and the weekly timing. Shared by facebook-manager.js (the phone) and
   .github/scripts/facebook-weekly.mjs (the weekly job), so both write exactly the same post.
   Needs events-lib.js first. Dates are plain "YYYY-MM-DD" and times "HH:MM", always McMillin Farm local time (Pacific).

   The weekly rhythm (decided 2026-12-12):
     Saturday 5:00 PM   a draft of the COMING Monday-to-Sunday week is written and emailed for approval
     (any time after)   the approver opens the phone screen and taps Approve (or Skip)
     Sunday 10:00 AM    an approved post goes to the Facebook Page, the day before its week starts
   A week is named by its Monday ("2026-12-14"). Nothing is posted unless a person approved it. */
(function (root) {
  function L() { return root.EventsLib; }
  /* Brewhouse regular hours and holidays (holidays-lib.js). In a browser the page loads it first; the weekly job loads it here. */
  function H() { return root.HolidaysLib || (typeof require === 'function' ? require('./holidays-lib.js') : null); }
  var DEFAULT_LINK = 'https://mcmillinbrew.com/events/';              // the Brewhouse post's calendar link (the text is written for the Brewhouse)
  var COLLECTIVE_LINK = 'https://mcmillincollective.com/events/';      // the Collective post says the same with this link
  var BREW_NAME = 'McMillin Farm Brewhouse', COLL_NAME = 'McMillin Farm Collective';
  var DRAFT_FROM = '17:00';    // Saturday: the draft for the coming week appears
  var POST_AT = '10:00';       // Sunday: an approved post goes out

  function addDays(date, n) { var d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dowOf(date) { return new Date(date + 'T00:00:00Z').getUTCDay(); }   // 0 = Sunday

  /* Which week the screen and the job are about right now.
     From Saturday 5 PM through Sunday it is the COMING week (the one being drafted, approved and posted).
     On every other day it is the week we are in (so the screen still shows what went out last Sunday). */
  function weekInfo(now) {
    var p = L().pacificNow(now), dow = dowOf(p.date);
    var currentMonday = addDays(p.date, -((dow + 6) % 7)), nextMonday = addDays(currentMonday, 7);
    var inWindow = (dow === 6 && p.time >= DRAFT_FROM) || dow === 0;
    return { weekStart: inWindow ? nextMonday : currentMonday, currentMonday: currentMonday, nextMonday: nextMonday, today: p.date, time: p.time, draftWindow: inWindow };
  }
  /* A draft is written from Saturday 5:00 PM Pacific, through Sunday (so a skipped Saturday run is caught up). */
  function draftDue(now) { return weekInfo(now).draftWindow; }

  /* When an approved post goes out: the Sunday before the week, 10:00 AM Pacific. */
  function postTime(weekStart) { return { date: addDays(weekStart, -1), time: POST_AT }; }
  function postDue(weekStart, now) {
    var p = L().pacificNow(now), t = postTime(weekStart);
    return (p.date + ' ' + p.time) >= (t.date + ' ' + t.time);
  }
  /* Past the end of the week (its Sunday is over): too late to post it. */
  function weekOver(weekStart, now) { return L().pacificNow(now).date > addDays(weekStart, 6); }
  /* 'Sunday, Dec 13 at 10 AM' */
  function postWhen(weekStart) {
    var date = postTime(weekStart).date, name = new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    return name + ', ' + shortDay(date) + ' at 10 AM';
  }

  /* Events that touch the Monday-to-Sunday week and are not already over. */
  function eventsForWeek(events, weekStart, now) {
    var lib = L(), weekEnd = addDays(weekStart, 6), pn = lib.pacificNow(now);
    return lib.sortEvents(events.filter(function (e) {
      if (!lib.validDate(e.date)) return false;
      var last = lib.lastDay(e);
      return e.date <= weekEnd && last >= weekStart && !lib.isPast(e, pn);
    }));
  }

  function shortDay(date) { var p = L().dateParts(date); return p.month.slice(0, 3) + ' ' + p.day; }
  function dayHeading(date) { var p = L().dateParts(date); return p.dowLong + ', ' + p.month.slice(0, 3) + ' ' + p.day; }
  function runHeading(e) {
    var end = L().lastDay(e), a = L().dateParts(e.date), b = L().dateParts(end);
    return shortDay(e.date) + '–' + (a.monthKey === b.monthKey ? String(b.day) : shortDay(end));
  }

  /* The post: a heading, one line per event grouped by day, and the calendar link. Plain text (Facebook shows no formatting).
     An empty week gives ''. */
  /* 'Dec 14–20', or 'Dec 28 – Jan 3' when the week crosses a month. Used by the post and by the pictures. */
  function weekRange(weekStart) {
    var lib = L(), weekEnd = addDays(weekStart, 6), a = lib.dateParts(weekStart), b = lib.dateParts(weekEnd);
    return a.monthKey === b.monthKey ? shortDay(weekStart) + '–' + b.day : shortDay(weekStart) + ' – ' + shortDay(weekEnd);
  }
  function longDay(date) { var p = L().dateParts(date), h = H(); return h.DAY_NAMES[h.dowOf(date)] + ', ' + p.month + ' ' + p.day; }
  /* The sentences for a week with holidays but no events: "We will be closed Christmas Eve and Christmas Day. We'll be open Saturday, December 26 at noon." */
  function noticeSentences(n) {
    var h = H(), out = [];
    n.closed.forEach(function (r) {
      out.push('We will be closed ' + h.listWord(r.names) + '.' + (r.reopen ? ' We’ll be open ' + longDay(r.reopen.date) + ' at ' + h.timeWord(r.reopen.time) + '.' : ''));
    });
    n.items.forEach(function (it) {
      if (it.kind === 'limited' || it.kind === 'open') out.push('We’ll be open ' + h.rangeWord(it.open, it.close, ' to ') + ' on ' + it.name + '.');
    });
    return out;
  }
  /* The day groups of a week with events, in date order, with the holiday lines in their place:
       Dec 24–25 / • Closed for Christmas Eve and Christmas Day      Sat, Dec 26 / • Open at noon      Sun, Feb 14 / • Open noon–8 PM for Valentine's Day */
  /* An event's description, under its line: the calendar's own words on one line, so "$5 pints during the game." reaches the post.
     Cut at a word with "…" past 200 characters. */
  function descOf(e) {
    var t = String(e.desc || '').replace(/\s+/g, ' ').trim();
    if (t.length > 200) t = t.slice(0, 199).replace(/\s+\S*$/, '') + '…';
    return t;
  }
  function dayEntries(events, weekStart, n) {
    var lib = L(), h = H(), weekEnd = addDays(weekStart, 6), out = [];
    events.forEach(function (e) {
      var bits = [lib.fmtRange(e.start, e.end), e.cost].filter(Boolean);
      out.push({ date: e.date, order: 1, heading: lib.lastDay(e) !== e.date ? runHeading(e) : dayHeading(e.date), line: '• ' + e.title + (bits.length ? ' · ' + bits.join(' · ') : '') + (e.also ? ' (' + e.also + ')' : '') + (descOf(e) ? '\n' + descOf(e) : '') });
    });
    n.closed.forEach(function (r) {
      out.push({ date: r.from, order: 0, heading: r.from === r.to ? dayHeading(r.from) : shortDay(r.from) + '–' + (L().dateParts(r.from).monthKey === L().dateParts(r.to).monthKey ? L().dateParts(r.to).day : shortDay(r.to)), line: '• Closed for ' + h.listWord(r.names) });
      if (r.reopen && r.reopen.date <= weekEnd) out.push({ date: r.reopen.date, order: 0, heading: dayHeading(r.reopen.date), line: '• Open at ' + h.timeWord(r.reopen.time) });
    });
    n.items.forEach(function (it) {
      if (it.kind === 'limited' || it.kind === 'open') out.push({ date: it.date, order: 0, heading: dayHeading(it.date), line: '• Open ' + h.rangeWord(it.open, it.close, '–') + ' for ' + it.name });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order; });
  }
  /* The Brewhouse's version of the post (the Collective's is made from it by forPage). cfg is the contents of holidays.json.
     An empty week (no event, no holiday) gives ''. */
  function buildMessage(events, weekStart, link, cfg) {
    var h = H(), n = h.notices(weekStart, cfg);
    if (!events.length && !n.items.length) return '';
    var range = weekRange(weekStart), lines = ['This week at McMillin Farm (' + range + ')', ''];
    if (n.greeting) lines.push(n.greeting + ' from all of us at ' + BREW_NAME + '.', '');
    if (events.length) {
      var last = '';
      dayEntries(events, weekStart, n).forEach(function (e) {
        if (e.heading !== last) { if (last) lines.push(''); lines.push(e.heading); last = e.heading; }
        lines.push(e.line);
      });
      lines.push('');
    } else {
      noticeSentences(n).forEach(function (t) { lines.push(t, ''); });
    }
    if (h.usualWeek(weekStart, cfg)) lines.push(h.hoursLine(cfg), '');   // not said in a week with a closed or limited day: the day lines already say it
    lines.push('Details and the full calendar: ' + (link || DEFAULT_LINK));
    return lines.join('\n');
  }
  /* The text for one Page. The box on the phone holds the Brewhouse version; the Collective gets the same words with three differences:
     its own name in the greeting line, no line about the Brewhouse's opening hours, and its own calendar link. */
  function forPage(message, key, cfg, link) {
    var text = String(message || '');
    if (key !== 'coll') return text;
    var hl = H().hoursLine(cfg), lines = text.split('\n'), out = [];
    for (var i = 0; i < lines.length; i++) {
      if (lines[i] === hl) { if (lines[i + 1] === '' ) i++; continue; }
      out.push(lines[i].replace(/^(.* from all of us at )McMillin Farm Brewhouse\.$/, '$1' + COLL_NAME + '.'));
    }
    text = out.join('\n');
    var from = link || DEFAULT_LINK;
    return text.split(from).join(COLLECTIVE_LINK);
  }

  /* The draft for the current week (see weekInfo), built from events.json's and holidays.json's parsed contents. */
  function makeWeek(eventsRaw, now, link, holidaysRaw) {
    var w = weekInfo(now), list = eventsForWeek(L().cleanData(eventsRaw).events, w.weekStart, now), n = H().notices(w.weekStart, holidaysRaw);
    return { weekStart: w.weekStart, eventCount: list.length, noticeCount: n.items.length, message: buildMessage(list, w.weekStart, link, holidaysRaw) };
  }
  /* How many things a week's post is about: events plus holidays. Zero means there is nothing to post. */
  function itemCount(rec) { return ((rec && rec.eventCount) | 0) + ((rec && rec.noticeCount) | 0); }

  /* '2026-12-14' -> 'Dec 14 – Dec 20' */
  function weekLabel(weekStart) { return shortDay(weekStart) + ' – ' + shortDay(addDays(weekStart, 6)); }

  /* The two Pages every post goes to. Each has a Facebook Page and the Instagram account linked to it, and its own picture.
     env is the middle of the GitHub setting names: FACEBOOK_<env>_PAGE_ID, FACEBOOK_<env>_PAGE_TOKEN, INSTAGRAM_<env>_ID. */
  var TARGETS = [
    { key: 'brew', name: 'McMillin Farm Brewhouse', handle: '@mcmilinfarmbrewhouse', env: 'BREWHOUSE' },
    { key: 'coll', name: 'McMillin Farm Collective', handle: '@mcmillincollective', env: 'COLLECTIVE' }
  ];
  var IG_MAX = 2200;   // Instagram's caption limit, in characters
  /* The generated picture for a week and a Page, and the only path shape a picture may have (the job and the phone both check it). */
  function defaultPicture(weekStart, key) { return 'facebook-img/' + weekStart + '-' + key + '.jpg'; }
  function safePicture(p) { return /^facebook-img\/[A-Za-z0-9._-]+\.jpg$/.test(String(p || '')) ? String(p) : ''; }
  /* A week's pictures, with the generated one filled in wherever nothing valid is saved: { brew: {src, path, fitted}, coll: {...} }.
     fitted says how a chosen picture was padded to Instagram's shape: 'sides' (plain bars left and right), 'ends' (above and below) or '' (not padded). */
  function picturesOf(weekStart, rec) {
    var out = {}, have = (rec && rec.pictures) || {};
    TARGETS.forEach(function (t) {
      var p = have[t.key] || {}, path = safePicture(p.path);
      out[t.key] = (p.src === 'custom' && path) ? { src: 'custom', path: path, fitted: (p.fitted === 'sides' || p.fitted === 'ends') ? p.fitted : '' } : { src: 'default', path: defaultPicture(weekStart, t.key), fitted: '' };
    });
    return out;
  }

  /* ---- More pictures after the first (up to 10 in all) ----
     The first picture is the Page's own (generated, or one a person chose). After it come the same pictures on both Pages: the flyer of each event
     that week (added by the picture job, in date order) and any a person added. Each is stored already padded to Instagram's 4:5 shape, so a swipe
     post never crops a flyer. rec.extras = [{ src: 'calendar' | 'mine', path, id, title, date, img }], rec.removed = [event ids the person took off],
     rec.leftOut = [titles that did not fit]. */
  var MAX_PICS = 10;
  function flyerPath(weekStart, id) { return 'facebook-img/' + weekStart + '-ev-' + String(id).replace(/[^A-Za-z0-9._-]/g, '_') + '.jpg'; }
  function safeFlyer(p) { return /^events-img\/[A-Za-z0-9._-]+$/.test(String(p || '')) ? String(p) : ''; }
  function extrasOf(rec) {
    var out = [], seen = {};
    ((rec && Array.isArray(rec.extras)) ? rec.extras : []).forEach(function (x) {
      var path = x && safePicture(x.path);
      if (!path || seen[path] || (x.src !== 'calendar' && x.src !== 'mine')) return;
      seen[path] = 1;
      out.push({ src: x.src, path: path, id: x.src === 'calendar' ? String(x.id || '') : '', title: String(x.title || '').slice(0, 140), date: String(x.date || ''), img: x.src === 'calendar' ? safeFlyer(x.img) : '' });
    });
    return out.slice(0, MAX_PICS - 1);
  }
  /* Brings a week's extras up to date with its events: the flyer of every event that week that has one, in date order, after whatever is already
     there, except the ones a person removed; a calendar picture whose event is gone (or lost its flyer) is dropped. Pictures a person added stay.
     Returns { extras, removed, leftOut } and never changes the record. */
  function syncExtras(weekStart, rec, events) {
    var have = extrasOf(rec), removed = ((rec && Array.isArray(rec.removed)) ? rec.removed : []).map(String);
    var cands = events.filter(function (e) { return safeFlyer(e.img) && e.id; }).map(function (e, i) { return { e: e, i: i }; }).sort(function (a, b) { return a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : (a.e.start || '') < (b.e.start || '') ? -1 : (a.e.start || '') > (b.e.start || '') ? 1 : a.i - b.i; }).map(function (x) { return x.e; });
    var byId = {}; cands.forEach(function (e) { byId[String(e.id)] = e; });
    var extras = have.filter(function (x) { return x.src === 'mine' || byId[x.id]; }).map(function (x) {
      if (x.src === 'calendar') { var e = byId[x.id]; x.title = e.title; x.date = e.date; x.img = e.img; }
      return x;
    });
    var leftOut = [];
    cands.forEach(function (e) {
      var id = String(e.id);
      if (removed.indexOf(id) >= 0 || extras.some(function (x) { return x.src === 'calendar' && x.id === id; })) return;
      if (extras.length >= MAX_PICS - 1) { leftOut.push(e.title); return; }
      extras.push({ src: 'calendar', path: flyerPath(weekStart, id), id: id, title: e.title, date: e.date, img: e.img });
    });
    return { extras: extras, removed: removed, leftOut: leftOut };
  }
  /* Every picture of a post for one Page, in order: its own first picture, then the extras. */
  function pictureList(weekStart, rec, key) { var p = picturesOf(weekStart, rec); return [p[key].path].concat(extrasOf(rec).map(function (x) { return x.path; })); }

  var api = { MAX_PICS: MAX_PICS, extrasOf: extrasOf, syncExtras: syncExtras, flyerPath: flyerPath, safeFlyer: safeFlyer, pictureList: pictureList, forPage: forPage, itemCount: itemCount, COLLECTIVE_LINK: COLLECTIVE_LINK, BREW_NAME: BREW_NAME, COLL_NAME: COLL_NAME, TARGETS: TARGETS, IG_MAX: IG_MAX, defaultPicture: defaultPicture, safePicture: safePicture, picturesOf: picturesOf, weekRange: weekRange, DEFAULT_LINK: DEFAULT_LINK, addDays: addDays, weekInfo: weekInfo, draftDue: draftDue, postTime: postTime, postDue: postDue, weekOver: weekOver, postWhen: postWhen,
    eventsForWeek: eventsForWeek, buildMessage: buildMessage, makeWeek: makeWeek, weekLabel: weekLabel };
  root.FacebookLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
