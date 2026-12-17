/* Brewhouse regular hours and holiday hours. Shared by holidays-manager.js (the phone screen in the Events tab), facebook-lib.js and
   facebook-card.js (the weekly post and its picture) and the weekly job, so all of them read the same rules.
   The settings live in holidays.json. A holiday that is not in that file uses the default below. Dates are plain "YYYY-MM-DD",
   times "HH:MM", always McMillin Farm local time (Pacific).

   A holiday has one of three treatments (decided by Todd, 2026-12-14):
     closed   the Brewhouse is closed that day (when it falls on a regular open day)
     limited  open, but with its own hours that day
     open     open as usual; the post only mentions the day
   A holiday that falls on a day the Brewhouse is closed anyway (Monday, Tuesday) only gets its greeting. */
(function (root) {
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var DEFAULT_HOURS = { days: [3, 4, 5, 6, 0], open: '12:00', close: '20:00' };   // Wednesday to Sunday, noon to 8 PM (0 = Sunday)
  var MODES = ['closed', 'limited', 'open'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function addDays(date, n) { var d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dowOf(date) { return new Date(date + 'T00:00:00Z').getUTCDay(); }
  /* The nth (1-based) given weekday of a month, e.g. the 4th Thursday of November. */
  function nth(y, m, dow, n) { var first = dowOf(iso(y, m, 1)); return iso(y, m, 1 + ((dow - first + 7) % 7) + (n - 1) * 7); }
  function lastOf(y, m, dow) { var days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lastDow = dowOf(iso(y, m, days)); return iso(y, m, days - ((lastDow - dow + 7) % 7)); }

  /* Every holiday the Brewhouse knows, in the order of the year. mode is what the Brewhouse does by default. */
  var HOLIDAYS = [
    { id: 'new-years-day', name: 'New Year’s Day', greeting: 'Happy New Year', mode: 'closed', on: function (y) { return iso(y, 1, 1); } },
    { id: 'valentines', name: 'Valentine’s Day', greeting: 'Happy Valentine’s Day', mode: 'open', on: function (y) { return iso(y, 2, 14); } },
    { id: 'presidents', name: 'Presidents’ Day', greeting: 'Happy Presidents’ Day', mode: 'open', on: function (y) { return nth(y, 2, 1, 3); } },
    { id: 'st-patricks', name: 'St. Patrick’s Day', greeting: 'Happy St. Patrick’s Day', mode: 'open', on: function (y) { return iso(y, 3, 17); } },
    { id: 'cinco', name: 'Cinco de Mayo', greeting: 'Happy Cinco de Mayo', mode: 'open', on: function (y) { return iso(y, 5, 5); } },
    { id: 'mothers', name: 'Mother’s Day', greeting: 'Happy Mother’s Day', mode: 'open', on: function (y) { return nth(y, 5, 0, 2); } },
    { id: 'memorial', name: 'Memorial Day', greeting: 'Happy Memorial Day', mode: 'open', on: function (y) { return lastOf(y, 5, 1); } },
    { id: 'fathers', name: 'Father’s Day', greeting: 'Happy Father’s Day', mode: 'open', on: function (y) { return nth(y, 6, 0, 3); } },
    { id: 'july-4', name: 'Fourth of July', greeting: 'Happy Fourth of July', mode: 'open', on: function (y) { return iso(y, 7, 4); } },
    { id: 'labor', name: 'Labor Day', greeting: 'Happy Labor Day', mode: 'open', on: function (y) { return nth(y, 9, 1, 1); } },
    { id: 'thanksgiving', name: 'Thanksgiving Day', greeting: 'Happy Thanksgiving', mode: 'closed', on: function (y) { return nth(y, 11, 4, 4); } },
    { id: 'christmas-eve', name: 'Christmas Eve', greeting: 'Merry Christmas', mode: 'closed', on: function (y) { return iso(y, 12, 24); } },
    { id: 'christmas', name: 'Christmas Day', greeting: 'Merry Christmas', mode: 'closed', on: function (y) { return iso(y, 12, 25); } },
    { id: 'new-years-eve', name: 'New Year’s Eve', greeting: 'Happy New Year', mode: 'closed', on: function (y) { return iso(y, 12, 31); } }
  ];

  function validTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')); }
  function cleanGreeting(g, fallback) { var s = String(g == null ? '' : g).replace(/[\r\n]+/g, ' ').trim().slice(0, 60); return s || fallback; }

  /* The settings as the rest of the code uses them: every holiday present, every value checked. Anything missing or odd falls back to the default. */
  function clean(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var h = raw.hours && typeof raw.hours === 'object' ? raw.hours : {};
    var days = Array.isArray(h.days) ? h.days.filter(function (n, i, a) { return n === (n | 0) && n >= 0 && n <= 6 && a.indexOf(n) === i; }) : [];
    var hours = { days: days.length ? days : DEFAULT_HOURS.days.slice(), open: validTime(h.open) ? h.open : DEFAULT_HOURS.open, close: validTime(h.close) ? h.close : DEFAULT_HOURS.close };
    if (hours.close <= hours.open) { hours.open = DEFAULT_HOURS.open; hours.close = DEFAULT_HOURS.close; }
    var src = raw.holidays && typeof raw.holidays === 'object' ? raw.holidays : {}, out = {};
    HOLIDAYS.forEach(function (def) {
      var s = Object.prototype.hasOwnProperty.call(src, def.id) && src[def.id] && typeof src[def.id] === 'object' ? src[def.id] : {};
      var mode = MODES.indexOf(s.mode) >= 0 ? s.mode : def.mode;
      var o = validTime(s.open) ? s.open : hours.open, c = validTime(s.close) ? s.close : hours.close;
      if (mode === 'limited' && c <= o) { o = hours.open; c = hours.close; }
      out[def.id] = { mode: mode, open: o, close: c, greeting: cleanGreeting(s.greeting, def.greeting) };
    });
    return { hours: hours, holidays: out };
  }

  /* '12:00' -> 'noon', '16:00' -> '4 PM', '16:30' -> '4:30 PM' */
  function timeWord(t) {
    var p = String(t).split(':'), h = +p[0], m = +p[1];
    if (h === 12 && m === 0) return 'noon';
    var ap = h < 12 ? 'AM' : 'PM', h12 = h % 12 || 12;
    return h12 + (m ? ':' + pad(m) : '') + ' ' + ap;
  }
  /* 'noon–8 PM', '10 AM–4 PM', '4–8 PM' (a shared AM/PM is written once). sep is the dash or the word between the times. */
  function rangeWord(a, b, sep) {
    var x = timeWord(a), y = timeWord(b);
    if (sep === '–' && /AM$|PM$/.test(x) && x.slice(-2) === y.slice(-2)) x = x.slice(0, -3);
    return x + (sep || '–') + y;
  }
  /* 'Wednesday to Sunday' when the open days run together, otherwise the names in a list. short gives 'Wed–Sun'. */
  function daysWord(days, short) {
    var order = [1, 2, 3, 4, 5, 6, 0], on = order.filter(function (d) { return days.indexOf(d) >= 0; });
    var nm = function (d) { return short ? DAY_NAMES[d].slice(0, 3) : DAY_NAMES[d]; };
    var idx = on.map(function (d) { return order.indexOf(d); }), run = idx.every(function (v, i) { return !i || v === idx[i - 1] + 1; });
    if (on.length === 1) return nm(on[0]);
    if (run) return nm(on[0]) + (short ? '–' : ' to ') + nm(on[on.length - 1]);
    return on.map(nm).join(', ').replace(/, ([^,]*)$/, ' and $1');
  }
  /* 'Open Wednesday to Sunday, noon to 8 PM.'  (short: 'Open Wed–Sun, noon–8 PM') */
  function hoursLine(cfg, short) {
    var h = clean(cfg).hours;
    return short ? 'Open ' + daysWord(h.days, true) + ', ' + rangeWord(h.open, h.close, '–')
      : 'Open ' + daysWord(h.days, false) + ', ' + rangeWord(h.open, h.close, ' to ') + '.';
  }

  /* True for an ordinary week: no closed day and no limited-hours day. The standing "Open Wednesday to Sunday" line is only said in those weeks;
     in a week with a closure (Christmas, Thanksgiving) it would contradict the day-by-day lines, which already say when the Brewhouse is open. */
  function usualWeek(weekStart, cfg) {
    return !weekItems(weekStart, cfg).some(function (it) { return it.kind === 'closed' || it.kind === 'limited'; });
  }

  function holidaysOn(date, cfg) {
    var y = +date.slice(0, 4), c = clean(cfg), out = [];
    HOLIDAYS.forEach(function (def) { if (def.on(y) === date) out.push(def); });
    return out.map(function (def) { return { def: def, set: c.holidays[def.id] }; });
  }
  /* What a holiday does on its day: closed / limited / open when the Brewhouse is open that weekday, otherwise only a greeting. */
  function itemOf(date, def, set, hours) {
    var kind = hours.days.indexOf(dowOf(date)) < 0 ? 'greet' : set.mode;
    var item = { date: date, id: def.id, name: def.name, greeting: set.greeting, mode: set.mode, kind: kind, open: '', close: '' };
    if (kind === 'limited') { item.open = set.open; item.close = set.close; }
    if (kind === 'open') { item.open = hours.open; item.close = hours.close; }
    return item;
  }
  /* The holidays inside a Monday-to-Sunday week, in date order. */
  function weekItems(weekStart, cfg) {
    var c = clean(cfg), out = [];
    for (var i = 0; i < 7; i++) {
      var date = addDays(weekStart, i);
      holidaysOn(date, c).forEach(function (x) { out.push(itemOf(date, x.def, x.set, c.hours)); });
    }
    return out;
  }
  /* What the post and the picture say about a week's holidays:
       greeting  'Merry Christmas', or 'Merry Christmas and Happy New Year' when two different ones meet in a week; '' with no holiday
       items     the week's holidays (see itemOf)
       closed    runs of closed days: { from, to, names, reopen: { date, time } } (reopen is the next day the Brewhouse is open) */
  function notices(weekStart, cfg) {
    var c = clean(cfg), items = weekItems(weekStart, c), greets = [];
    items.forEach(function (it) { if (it.greeting && greets.indexOf(it.greeting) < 0) greets.push(it.greeting); });
    var runs = [];
    items.filter(function (it) { return it.kind === 'closed'; }).forEach(function (it) {
      var last = runs[runs.length - 1];
      if (last && addDays(last.to, 1) === it.date) { last.to = it.date; last.names.push(it.name); }
      else runs.push({ from: it.date, to: it.date, names: [it.name], reopen: null });
    });
    runs.forEach(function (r) {
      for (var i = 1; i <= 8; i++) {
        var date = addDays(r.to, i);
        if (c.hours.days.indexOf(dowOf(date)) < 0) continue;
        var hs = holidaysOn(date, c).map(function (x) { return itemOf(date, x.def, x.set, c.hours); });
        if (hs.some(function (it) { return it.kind === 'closed'; })) continue;
        var lim = hs.filter(function (it) { return it.kind === 'limited'; })[0];
        r.reopen = { date: date, time: lim ? lim.open : c.hours.open }; break;
      }
    });
    return { greeting: greets.join(' and '), items: items, closed: runs };
  }
  /* 'Thanksgiving Day' / 'Christmas Eve and Christmas Day' / 'A, B and C' */
  function listWord(names) { return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]; }
  /* The next date of a holiday on or after a day (for the settings screen). */
  function nextDate(def, from) {
    var y = +from.slice(0, 4), d = def.on(y);
    return d >= from ? d : def.on(y + 1);
  }

  var api = { DAY_NAMES: DAY_NAMES, DEFAULT_HOURS: DEFAULT_HOURS, MODES: MODES, HOLIDAYS: HOLIDAYS, clean: clean, timeWord: timeWord, rangeWord: rangeWord, daysWord: daysWord,
    hoursLine: hoursLine, usualWeek: usualWeek, weekItems: weekItems, notices: notices, listWord: listWord, nextDate: nextDate, itemOf: itemOf, validTime: validTime, addDays: addDays, dowOf: dowOf };
  root.HolidaysLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
