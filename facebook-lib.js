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
  var DEFAULT_LINK = 'https://mcmillincollective.com/events/';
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
  function buildMessage(events, weekStart, link) {
    if (!events.length) return '';
    var lib = L(), weekEnd = addDays(weekStart, 6), a = lib.dateParts(weekStart), b = lib.dateParts(weekEnd);
    var range = a.monthKey === b.monthKey ? shortDay(weekStart) + '–' + b.day : shortDay(weekStart) + ' – ' + shortDay(weekEnd);
    var lines = ['This week at McMillin Farm (' + range + ')', ''], last = '';
    events.forEach(function (e) {
      var heading = lib.lastDay(e) !== e.date ? runHeading(e) : dayHeading(e.date);   // a run of days is one entry under its own dates
      if (heading !== last) { if (last) lines.push(''); lines.push(heading); last = heading; }
      var bits = [lib.fmtRange(e.start, e.end), e.cost].filter(Boolean);
      lines.push('• ' + e.title + (bits.length ? ' · ' + bits.join(' · ') : '') + (e.also ? ' (' + e.also + ')' : ''));
    });
    lines.push('', 'Details and the full calendar: ' + (link || DEFAULT_LINK));
    return lines.join('\n');
  }

  /* The draft for the current week (see weekInfo), built from events.json's parsed contents. */
  function makeWeek(eventsRaw, now, link) {
    var w = weekInfo(now), list = eventsForWeek(L().cleanData(eventsRaw).events, w.weekStart, now);
    return { weekStart: w.weekStart, eventCount: list.length, message: buildMessage(list, w.weekStart, link) };
  }

  /* '2026-12-14' -> 'Dec 14 – Dec 20' */
  function weekLabel(weekStart) { return shortDay(weekStart) + ' – ' + shortDay(addDays(weekStart, 6)); }

  var api = { DEFAULT_LINK: DEFAULT_LINK, addDays: addDays, weekInfo: weekInfo, draftDue: draftDue, postTime: postTime, postDue: postDue, weekOver: weekOver, postWhen: postWhen,
    eventsForWeek: eventsForWeek, buildMessage: buildMessage, makeWeek: makeWeek, weekLabel: weekLabel };
  root.FacebookLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
