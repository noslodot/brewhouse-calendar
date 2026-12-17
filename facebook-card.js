/* The picture that goes with the weekly post: 1080 x 1350 (Instagram's 4:5), one per Page, built as a web page and photographed by
   .github/scripts/facebook-pictures.mjs. Needs events-lib.js, holidays-lib.js and facebook-lib.js first.
   One layout for every week (decided 2026-12-14): the logo and "This week at the farm" at the top (the Brewhouse's opening hours under it),
   then the dates, then (holiday weeks only) the greeting, then the days in date order with each holiday in its place, and at the bottom
   "Full calendar: <that Page's own address>". Two looks: 'brew' (the Brewhouse's maroon and
   gold, with its logo) and 'coll' (the Collective's cream and green). Up to 6 events are listed; more become "+ N more".
   Fonts are Arial and Times New Roman, which the build machine (Linux) replaces with Liberation Sans and Liberation Serif. Those have the
   same letter widths, so the lines break the same on every machine. */
(function (root) {
  var THEMES = {
    brew: { bg: '#3a0808', fg: '#ffffff', accent: '#e6bd7c', muted: 'rgba(255,255,255,.74)', rule: 'rgba(230,189,124,.55)', chipBg: '#e6bd7c', chipFg: '#3a0808', badgeBg: 'rgba(255,255,255,.08)', logo: true },
    coll: { bg: '#F8F2E4', fg: '#25432A', accent: '#8A6418', muted: 'rgba(37,67,42,.82)', rule: 'rgba(37,67,42,.35)', chipBg: '#8A6418', chipFg: '#ffffff', badgeBg: 'rgba(37,67,42,.07)', logo: false }
  };
  var CAP = 6;
  function esc(s) { return root.EventsLib.esc(s); }

  function rowHtml(e) {
    var L = root.EventsLib, box = L.dateBox(e), time = L.fmtRange(e.start, e.end), cost = String(e.cost || '').trim();
    var chip = cost && cost.length <= 22 ? '<span class="chip">' + esc(cost.toUpperCase()) + '</span>' : '';
    var meta = esc(time) + (time && chip ? ' ' : '') + chip;
    return '<div class="row"><div class="badge' + (box.multi ? ' multi' : '') + '"><div class="dow">' + esc(box.w) + '</div><div class="num">' + esc(box.d) + '</div></div>' +
      '<div class="txt"><div class="title">' + esc(e.title) + '</div>' + (meta ? '<div class="meta">' + meta + '</div>' : '') + '</div></div>';
  }

  /* A holiday row: a day badge and what the Brewhouse does that day. kind 'shut' (closed) or 'open' (open, or with its own hours). */
  function hoursRow(date, kind, title, meta) {
    var box = root.EventsLib.dateBox({ date: date });
    return '<div class="row ' + kind + '"><div class="badge"><div class="dow">' + esc(box.w) + '</div><div class="num">' + esc(box.d) + '</div></div>' +
      '<div class="txt"><div class="title">' + esc(title) + '</div><div class="meta">' + esc(meta) + '</div></div></div>';
  }
  function strip(a, b) { return '<div class="strip"><b>' + esc(a) + '</b><span>' + esc(b) + '</span></div>'; }
  function dayName(date) { var H = root.HolidaysLib, p = root.EventsLib.dateParts(date); return H.DAY_NAMES[H.dowOf(date)].slice(0, 3) + ' ' + p.month.slice(0, 3) + ' ' + p.day; }
  /* The week's entries in date order: events, and the holidays in their place. With events a closure is one box between the days
     ("Closed Thu Dec 24 and Fri Dec 25 / Open Sat Dec 26 at noon"); a week of holidays alone lists each day as a row. */
  function entries(events, n, weekStart) {
    var H = root.HolidaysLib, weekEnd = root.FacebookLib.addDays(weekStart, 6), out = [];
    events.forEach(function (e) { out.push({ date: e.date, order: 1, html: rowHtml(e) }); });
    n.closed.forEach(function (r) {
      var names = H.listWord(r.names);
      if (events.length) {
        var days = r.from === r.to ? dayName(r.from) : dayName(r.from) + ' and ' + dayName(r.to);
        out.push({ date: r.from, order: 0, html: strip('Closed ' + days, r.reopen ? 'Open ' + dayName(r.reopen.date) + ' at ' + H.timeWord(r.reopen.time) : names) });
      } else {
        n.items.filter(function (it) { return it.kind === 'closed' && it.date >= r.from && it.date <= r.to; }).forEach(function (it) { out.push({ date: it.date, order: 0, html: hoursRow(it.date, 'shut', 'Closed', it.name) }); });
        if (r.reopen && r.reopen.date <= weekEnd) out.push({ date: r.reopen.date, order: 0, html: hoursRow(r.reopen.date, 'open', 'Open at ' + H.timeWord(r.reopen.time), H.DAY_NAMES[H.dowOf(r.reopen.date)] + ', ' + root.EventsLib.dateParts(r.reopen.date).month.slice(0, 3) + ' ' + root.EventsLib.dateParts(r.reopen.date).day) });
      }
    });
    n.items.forEach(function (it) {
      if (it.kind === 'limited' || it.kind === 'open') out.push({ date: it.date, order: 0, html: hoursRow(it.date, 'open', 'Open ' + H.rangeWord(it.open, it.close, '–'), it.name) });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order; });
  }

  /* opts: { theme: 'brew'|'coll', weekStart, events (already sorted, this week's), holidays (the contents of holidays.json), logo (a data: address for the Brewhouse logo) } */
  function cardHtml(opts) {
    var F = root.FacebookLib, H = root.HolidaysLib, theme = opts.theme === 'coll' ? 'coll' : 'brew';
    var t = THEMES[theme], events = opts.events || [], n = H.notices(opts.weekStart, opts.holidays);
    var all = entries(events, n, opts.weekStart), extra = Math.max(0, all.length - CAP);
    var tier = (all.length <= 3 && !n.greeting) ? 't1' : (all.length <= 5 ? 't2' : 't3');
    var rows = all.slice(0, CAP).map(function (x) { return x.html; }).join('') + (extra ? '<div class="more">+ ' + extra + ' more on the full calendar</div>' : '');
    var link = String(theme === 'coll' ? F.COLLECTIVE_LINK : F.DEFAULT_LINK).replace(/^https?:\/\//, '').replace(/\/+$/, '');
    var greet = n.greeting ? '<div class="greet"><i>' + esc(n.greeting) + '</i> from all of us at <b>' + esc(theme === 'coll' ? F.COLL_NAME : F.BREW_NAME) + '</b>.</div>' : '';
    var hrs = theme === 'brew' && H.usualWeek(opts.weekStart, opts.holidays) ? '<div class="hrs">' + esc(H.hoursLine(opts.holidays, true)) + '</div>' : '';
    var head = (t.logo && opts.logo) ? '<img class="logo" src="' + esc(opts.logo) + '" alt="">' : '<div class="wordmark">McMillin Farm<br>Collective</div>';
    var css = '*{box-sizing:border-box;margin:0;padding:0}' +
      'html,body{width:1080px;height:1350px;background:' + t.bg + ';color:' + t.fg + ';font-family:Arial,"Liberation Sans",Helvetica,sans-serif}' +
      '.card{width:1080px;height:1350px;padding:72px 72px 64px;display:flex;flex-direction:column}' +
      '.head{display:flex;align-items:center;justify-content:space-between;gap:30px}.logo{width:190px;height:auto}' +
      '.wordmark{font-family:"Times New Roman","Liberation Serif",Times,serif;font-size:50px;line-height:1.1;font-weight:700;color:' + t.accent + '}' +
      '.hd{display:flex;flex-direction:column;align-items:flex-end;gap:10px}' +
      '.kicker{text-align:right;white-space:nowrap;font-size:32px;letter-spacing:.12em;font-weight:700;color:' + t.accent + '}.hrs{white-space:nowrap;font-size:30px;font-weight:700;color:' + t.fg + '}' +
      '.shut .badge{opacity:.7}.open .badge{background:' + t.chipBg + ';border-color:' + t.chipBg + '}.open .dow,.open .num{color:' + t.chipFg + '}.open .title{color:' + t.accent + '}' +
      '.strip{border:4px solid ' + t.accent + ';border-radius:22px;background:' + t.badgeBg + ';padding:20px 28px;text-align:center}.strip b{display:block;font-size:44px;line-height:1.15;font-weight:700;color:' + t.fg + '}.strip span{display:block;margin-top:6px;font-size:36px;font-weight:700;color:' + t.accent + '}' +
      '.greet{font-size:46px;line-height:1.2;font-weight:400;color:' + t.muted + ';margin:-8px 0 26px;text-wrap:balance}.greet b{color:' + t.fg + ';font-weight:700}.greet i{font-style:normal;color:' + t.accent + ';font-weight:700}' +
      '.range{font-size:128px;line-height:1;font-weight:700;margin:34px 0;letter-spacing:-.01em}.rule{height:4px;background:' + t.rule + ';border-radius:2px}' +
      '.list{flex:1;display:flex;flex-direction:column;justify-content:center;gap:34px;padding:34px 0}.row{display:flex;gap:36px;align-items:center}' +
      '.badge{flex:none;width:150px;height:150px;border:4px solid ' + t.accent + ';border-radius:26px;background:' + t.badgeBg + ';display:flex;flex-direction:column;align-items:center;justify-content:center}' +
      '.dow{font-size:34px;font-weight:700;letter-spacing:.1em;color:' + t.accent + '}.num{font-size:80px;font-weight:700;line-height:1}' +
      '.badge.multi .dow,.badge.multi .num{white-space:nowrap}.badge.multi .dow{font-size:24px;letter-spacing:0}.badge.multi .num{font-size:46px}' +
      '.txt{flex:1;min-width:0}.title{font-size:56px;line-height:1.12;font-weight:700;text-wrap:balance;overflow-wrap:anywhere}' +
      '.meta{margin-top:10px;font-size:36px;line-height:1.25;color:' + t.muted + '}' +
      '.chip{display:inline-block;white-space:nowrap;font-size:28px;font-weight:700;letter-spacing:.08em;padding:2px 16px;border-radius:999px;background:' + t.chipBg + ';color:' + t.chipFg + ';vertical-align:2px;margin-left:8px}' +
      '.foot{text-align:center;font-size:38px;font-weight:700;color:' + t.muted + ';padding-top:30px}.foot b{color:' + t.fg + '}' +
      '.t2 .range{font-size:112px;margin:26px 0}.t2 .list{gap:24px;padding:26px 0}.t2 .badge{width:128px;height:128px}.t2 .num{font-size:66px}.t2 .dow{font-size:30px}.t2 .title{font-size:48px}.t2 .meta{font-size:34px}.t2 .badge.multi .dow{font-size:21px}.t2 .badge.multi .num{font-size:40px}' +
      '.t3 .range{font-size:100px;margin:20px 0}.t3 .list{gap:16px;padding:20px 0}.t3 .badge{width:108px;height:108px;border-radius:20px}.t3 .num{font-size:56px}.t3 .dow{font-size:26px}.t3 .title{font-size:42px}.t3 .meta{font-size:32px;margin-top:6px}.t3 .row{gap:28px}.t3 .badge.multi .dow{font-size:17px}.t3 .badge.multi .num{font-size:33px}' +
      '.more{font-size:34px;font-weight:700;text-align:center;color:' + t.accent + '}';
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + css + '</style></head><body><div class="card ' + tier + '" id="card">' +
      '<div class="head">' + head + '<div class="hd"><div class="kicker">THIS WEEK AT THE FARM</div>' + hrs + '</div></div>' +
      '<div class="range">' + esc(F.weekRange(opts.weekStart)) + '</div>' + greet + '<div class="rule"></div>' +
      '<div class="list" id="list">' + rows + '</div><div class="rule"></div>' +
      '<div class="foot">Full calendar: <b>' + esc(link) + '</b></div></div></body></html>';
  }

  var api = { cardHtml: cardHtml, THEMES: THEMES, CAP: CAP };
  root.FacebookCard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
